import { createCancelledTake } from "./cancelled-take";
import { createCaptures } from "./captures";
import { TAIL_MIN_MS, tailDone } from "./capture/policy";
import { createHistory, type History } from "./history";
import { historyApi } from "./history-actions";
import type { Target } from "./paste-plan";
import { failureOf, foreground, pasteLast, runJob, type Job, type Outcome } from "./pipeline";
import { reportSettled, tryStart } from "./start";
import { initialSession, MAX_RECORDING_MS, reduce, type Effect, type Session, type SessionEvent } from "./session";
import { defaultSettings, type Settings } from "./settings";
import type { CaptureHandle, CaptureResult, Clip, Dictation, DictationDeps, DictationErrorCode, DictationState, Notice, Unsubscribe } from "./types";

const ERROR_MS = 4000;
const NOTICE_MS = 1200;
const UNDO_NOTICE_MS = 10_000;
/** The "Cancelled" notice with its Undo button stays 10 seconds (see flashMs). */
const TAIL_POLL_MS = 50;
const flashMs = (notice: Notice): number => (notice.kind === "cancelled" && notice.undoable ? UNDO_NOTICE_MS : notice.kind === "no-speech" ? 2000 : NOTICE_MS);

type Flash = { error: DictationErrorCode; owner?: string } | { notice: Notice };

class Runtime implements Dictation {
  private settings: Settings;
  private session: Session = initialSession;
  private recorderQueue: Promise<unknown> = Promise.resolve();
  /** The language of the takes started with the second-language shortcut. */
  private readonly languages = new Map<number, string>();
  private jobQueue: Promise<void> = Promise.resolve();
  private readonly failedStarts = new Set<number>();
  private readonly targets = new Map<number, Promise<Target | undefined>>();
  private pending = 0;
  private readonly writes = new Set<Promise<void>>();
  private phase: "transcribing" | "pasting" = "transcribing";
  /** Ends the wait for the writer while one is running. */
  private skip: AbortController | undefined;
  /** The online send under way: the way to stop it, and the service while audio is going out. */
  private send: { stop: AbortController; to?: "openai" | "groq" | undefined } | undefined;
  private flashed: Flash | undefined;
  private cancelFlash: Unsubscribe | undefined;
  private cancelLimit: Unsubscribe | undefined;
  /** Running while the Undo notice is on offer: a later take's progress and "inserted" notice do not replace it. */
  private undoOffer: Unsubscribe | undefined;
  private readonly captures = createCaptures();
  private noUndo = false;
  private readonly listeners = new Set<(state: DictationState) => void>();
  private lastState: string;
  private unsubscribe: Unsubscribe | undefined;
  private disposed = false;
  private readonly store: History;
  private readonly cancelled: ReturnType<typeof createCancelledTake>;
  private readonly live: Promise<boolean>;
  readonly history: Dictation["history"];
  private readonly deps: DictationDeps;
  // The app knows a take by the clip object its recorder returned, so a changed copy remembers which one that was.
  private readonly originals = new WeakMap<Clip, Clip>();

  constructor(deps: DictationDeps) {
    this.deps = deps;
    this.settings = { ...defaultSettings, ...deps.settings };
    this.cancelled = createCancelledTake(deps.clock, (clip) => deps.settled?.(this.original(clip), true));
    this.store = createHistory({ storage: deps.storage, clock: deps.clock, retention: () => this.settings.retention, ...(deps.audio && { audio: deps.audio }), terms: () => this.settings.terms });
    this.history = historyApi({ store: this.store, deps: this.deps, settings: () => this.settings, disposed: () => this.disposed });
    this.lastState = JSON.stringify(this.state());
    this.live = this.install();
  }

  private original(clip: Clip): Clip {
    return this.originals.get(clip) ?? clip;
  }

  private derived(clip: Clip, changes: Partial<Clip>): Clip {
    const next = { ...clip, ...changes };
    this.originals.set(next, this.original(clip));
    return next;
  }

  private install(): Promise<boolean> {
    return this.deps.hotkeys
      .subscribe((e) => !this.disposed && this.dispatch({ type: "key", key: e.key, down: e.down, at: e.at }))
      .then(
        (unsubscribe) => {
          if (this.disposed) unsubscribe();
          else this.unsubscribe = unsubscribe;
          return true;
        },
        () => {
          this.flash({ error: "hotkey-failed" });
          return false;
        },
      );
  }

  state(): DictationState {
    const c = this.session.capture;
    const language = "id" in c ? this.languages.get(c.id) : undefined;
    if (c.kind === "hold" || c.kind === "toggle") return { status: "recording", mode: c.kind, ...(language && { language }) };
    if (c.kind === "locked") return { status: "locked", ...(language && { language }) };
    // Errors and other notices still show for their time, then the Undo notice is back.
    if (this.undoOffer && (!this.flashed || ("notice" in this.flashed && this.flashed.notice.kind === "inserted"))) return { status: "idle", notice: { kind: "cancelled", undoable: true } };
    if (this.pending > 0 && this.phase === "transcribing" && this.send?.to) return { status: "transcribing", online: this.send.to };
    if (this.pending > 0) return this.phase === "transcribing" && this.skip ? { status: "transcribing", rewriting: true } : { status: this.phase };
    if (this.flashed && "error" in this.flashed) return { status: "error", code: this.flashed.error, ...(this.flashed.owner && { owner: this.flashed.owner }) };
    return this.flashed ? { status: "idle", notice: this.flashed.notice } : { status: "idle" };
  }

  subscribe(listener: (state: DictationState) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  ready = (): Promise<boolean> => this.live;

  configure(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    void this.store.prune();
  }

  start(): void {
    if (!this.disposed) this.dispatch({ type: "start", at: this.deps.clock.now() });
  }

  stop(): void {
    this.dispatch({ type: "stop" });
  }

  cancel(): void {
    this.dispatch({ type: "cancel" });
  }

  dispose(): void {
    if (this.disposed) return;
    this.noUndo = true; // shutting down: the audio is dropped, not kept for an undo
    this.dispatch({ type: "cancel" });
    this.disposed = true;
    this.cancelFlash?.();
    this.endUndoOffer();
    this.cancelled.release();
    this.unsubscribe?.();
    this.listeners.clear();
  }

  /** True when a press that would begin a recording must wait because another feature has the microphone. */
  private micTaken(event: SessionEvent): boolean {
    const owner = this.deps.micOwner?.();
    const c = this.session.capture.kind;
    if (!owner || (c !== "idle" && c !== "armed")) return false;
    const begins = event.type === "start" || (event.type === "key" && event.down && !!event.key && (event.key === this.settings.hotkey || event.key === this.settings.secondKey));
    if (begins) this.flash({ error: "mic-in-use", owner });
    return begins;
  }

  /** A press that would begin a recording the app cannot take (the speech model lacks the second language). */
  private refused(event: SessionEvent): boolean {
    const c = this.session.capture.kind;
    if (event.type !== "key" || !event.down || !event.key || (c !== "idle" && c !== "armed")) return false;
    return !!this.deps.refuse?.(event.key);
  }

  /** The cancel key (or a cancel from a button) while the text is going in: typing stops and the text stays on the clipboard. */
  private cancelsInsert(event: SessionEvent): boolean {
    if (this.pending === 0 || this.phase !== "pasting" || !this.deps.inserter.cancel) return false;
    const cancel = event.type === "cancel" || (event.type === "key" && event.down && event.key === this.settings.cancelKey);
    if (cancel) this.deps.inserter.cancel();
    return cancel;
  }

  /** The cancel key (or the Skip button) while the writer works: the rewrite ends and the text goes in as said. */
  private skipsRewrite(event: SessionEvent): boolean {
    const s = this.state();
    if (s.status !== "transcribing" || !s.rewriting) return false;
    const skip = event.type === "cancel" || (event.type === "key" && event.down && event.key === this.settings.cancelKey);
    if (skip) this.skip?.abort();
    return skip;
  }

  /** The pill's button while the recording is being sent: the upload stops and nothing is inserted. `cancel()` does not do this, so pausing lets the take finish. */
  cancelSend(): boolean {
    const s = this.state();
    if (s.status !== "transcribing" || !s.online) return false;
    this.send?.stop.abort();
    return true;
  }

  /** The cancel key does the same. */
  private cancelsSend(event: SessionEvent): boolean {
    return event.type === "key" && event.down && event.key === this.settings.cancelKey && this.cancelSend();
  }

  private dispatch(event: SessionEvent): boolean {
    if (this.cancelsSend(event) || this.skipsRewrite(event) || this.cancelsInsert(event)) return true;
    if (this.micTaken(event) || this.refused(event)) return true;
    const step = reduce(this.session, event, this.settings);
    this.session = step.session;
    if (!("id" in step.session.capture)) this.endLimit();
    for (const effect of step.effects) this.run(effect);
    this.emit();
    return step.consumed;
  }

  private run(effect: Effect): void {
    switch (effect.type) {
      case "start-recording":
        return this.startRecording(effect.id, effect.prerollMs);
      case "finish-recording":
        return this.finishRecording(effect.id);
      case "discard-recording":
        return this.discardRecording(effect.id, effect.cancelled, effect.why);
      default:
        return effect satisfies never;
    }
  }

  // Recorder calls run one after another, so a press during the release tail waits for the old clip and a late release waits for a cold microphone.
  private inRecorderOrder<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.recorderQueue.then(fn);
    this.recorderQueue = result.then(
      () => undefined,
      () => undefined, // this step failed; the next one still runs, and its caller sees the rejection through `result`
    );
    return result;
  }

  private endLimit(): void {
    this.cancelLimit?.();
    this.cancelLimit = undefined;
  }

  private startRecording(id: number, prerollMs: number): void {
    this.flashed = undefined;
    this.cancelFlash?.();
    this.cancelled.release();
    this.endUndoOffer();
    this.endLimit();
    this.cancelLimit = this.deps.clock.after(MAX_RECORDING_MS, () => this.dispatch({ type: "limit", id }));
    this.targets.set(id, foreground(this.deps.inserter));
    const c = this.session.capture;
    // Fixed at the press: a setting changed mid-recording does not change the language of this take.
    if ("key" in c && c.key === this.settings.secondKey && this.settings.secondLanguage) this.languages.set(id, this.settings.secondLanguage);
    const language = this.languages.get(id);
    void this.inRecorderOrder(async () => {
      const failure = await tryStart(this.deps, prerollMs, language);
      if (!failure) return;
      this.failedStarts.add(id);
      this.captures.settle(id, { ok: false, code: failure });
      this.dispatch({ type: "failed", id });
      this.flash({ error: failure });
    });
  }

  private discardRecording(id: number, cancelled: boolean, why?: string): void {
    try {
      if (why) this.deps.log?.("discard", why);
    } catch {
      // a broken log must not leave the recorder running
    }
    this.targets.delete(id);
    this.captures.settle(id, { ok: false, code: "cancelled" });
    if (cancelled) this.flash({ notice: this.noUndo ? { kind: "cancelled" } : { kind: "cancelled", undoable: true } });
    void this.inRecorderOrder(async () => {
      const language = this.languages.get(id);
      this.languages.delete(id);
      if (this.failedStarts.delete(id)) return;
      try {
        if (cancelled && !this.noUndo) return this.cancelled.keep(this.derived(await this.deps.recorder.stop({ cancelled: true }), { ...(language && { language }) }));
        await this.deps.recorder.discard();
      } catch {
        // Nothing is left to discard if the recorder already stopped.
      }
    });
  }

  undoCancel(): boolean {
    if (!this.cancelled.held() || this.disposed) return false;
    const clip = this.cancelled.take()!;
    this.endUndoOffer();
    this.flashed = undefined;
    this.pending++;
    this.deps.held?.(this.original(clip), false);
    this.jobQueue = this.jobQueue.then(() => this.process({ clip: Promise.resolve(this.derived(clip, { replayed: true })), target: foreground(this.deps.inserter), again: true }));
    this.emit();
    return true;
  }

  restore(clip: Clip): void {
    if (this.disposed) return;
    this.pending++;
    this.jobQueue = this.jobQueue.then(() => this.process({ clip: Promise.resolve(clip), target: Promise.resolve(undefined), restored: true }));
    this.emit();
  }

  /** Resolves when every history write started after a paste has finished; call before quitting. */
  flush(): Promise<void> {
    return Promise.allSettled([...this.writes]).then(() => undefined);
  }

  async pasteLast(id?: string): Promise<"pasted" | "copied" | "empty" | "failed"> {
    await this.flush(); // the newest dictation may still be being saved
    return pasteLast({ deps: this.deps, history: this.store, settings: this.settings }, id);
  }

  capture(opts: { raw?: boolean } = {}): CaptureHandle {
    return this.captures.open(opts, {
      begin: () => {
        if (this.disposed || this.session.capture.kind !== "idle" || this.pending > 0) return undefined;
        const before = this.session.seq;
        this.dispatch({ type: "start", at: this.deps.clock.now() });
        return this.session.seq === before ? undefined : this.session.seq;
      },
      finish: () => void this.dispatch({ type: "stop" }),
      cancel: () => void this.dispatch({ type: "cancel" }),
    });
  }

  private finishRecording(id: number): void {
    this.pending++;
    const clip: Promise<Clip | undefined> = this.inRecorderOrder(async () => {
      if (this.failedStarts.delete(id)) return undefined;
      await this.tail();
      const stopped = await this.deps.recorder.stop();
      const language = this.languages.get(id);
      this.languages.delete(id);
      return language ? this.derived(stopped, { language }) : stopped;
    });
    const owned = this.captures.has(id);
    const job: Job = {
      clip,
      target: this.targets.get(id) ?? Promise.resolve(undefined),
      ...(this.captures.isRaw(id) && { raw: true }),
      ...(owned && { print: (r: CaptureResult) => this.captures.settle(id, r) }),
    };
    this.targets.delete(id);
    this.jobQueue = this.jobQueue.then(() => this.process(job));
  }

  /** Waits the minimum tail, then a little longer (up to the cap) while the person is still speaking. */
  private async tail(): Promise<void> {
    const from = this.deps.clock.now();
    const wait = (ms: number) => new Promise<void>((resolve) => this.deps.clock.after(ms, resolve));
    await wait(TAIL_MIN_MS);
    while (!tailDone(this.deps.clock.now() - from, this.deps.recorder.speaking?.())) await wait(TAIL_POLL_MS);
  }

  private async process(job: Job): Promise<void> {
    this.phase = "transcribing";
    const ctx = { deps: this.deps, history: this.store, settings: this.settings, inserting: () => this.insertingNow(), rewriting: () => this.rewritingNow(), sending: () => this.sendingNow(), background: (work: Promise<void>) => this.track(work) };
    let outcome: Outcome | undefined;
    try {
      outcome = await runJob(ctx, job);
    } catch {
      outcome = { error: "failed" }; // a port that throws must not stop the queue
    }
    this.pending--;
    // A take cancelled while sending is held for Undo like any cancelled one, so it is not reported as finished yet.
    const held = outcome && "notice" in outcome && outcome.notice.kind === "cancelled" ? await job.clip : undefined;
    if (held) {
      this.deps.held?.(this.original(held), true);
      this.cancelled.keep(held);
    } else await this.settle(job, outcome);
    // Printed text settled its capture already; anything else that ends a capture settles it here.
    job.print?.(failureOf(outcome));
    if (outcome) this.flash(outcome);
    else this.emit();
  }

  private async settle(job: Job, outcome: Outcome | undefined): Promise<void> {
    try {
      const clip = await job.clip;
      if (clip) reportSettled(this.deps, this.original(clip), outcome && "error" in outcome ? outcome.error : undefined);
    } catch {
      // the take never existed (the microphone failed to start): nothing to report
    }
  }

  private rewritingNow(): { signal: AbortSignal; end(): void } {
    const stop = new AbortController();
    this.skip = stop;
    this.emit();
    return {
      signal: stop.signal,
      end: () => {
        if (this.skip === stop) this.skip = undefined;
        this.emit();
      },
    };
  }

  private sendingNow(): { signal: AbortSignal; to(service: "openai" | "groq" | undefined): void; end(): void } {
    const send: NonNullable<Runtime["send"]> = { stop: new AbortController() };
    this.send = send;
    return {
      signal: send.stop.signal,
      to: (service) => {
        send.to = service;
        this.emit();
      },
      end: () => {
        if (this.send === send) this.send = undefined;
        this.emit();
      },
    };
  }

  private track(work: Promise<void>): void {
    const done = work.catch((e: unknown) => this.deps.log?.("history", `background failed: ${e instanceof Error ? e.name : "error"}`)).finally(() => this.writes.delete(done));
    this.writes.add(done);
  }

  private insertingNow(): void {
    this.phase = "pasting";
    this.emit();
  }

  private endUndoOffer(): void {
    this.undoOffer?.();
    this.undoOffer = undefined;
  }

  private flash(what: Flash): void {
    if ("notice" in what && what.notice.kind === "cancelled" && what.notice.undoable) {
      this.endUndoOffer();
      this.undoOffer = this.deps.clock.after(UNDO_NOTICE_MS, () => {
        this.undoOffer = undefined;
        this.emit();
      });
    }
    this.cancelFlash?.();
    this.flashed = what;
    const ms = "error" in what ? ERROR_MS : flashMs(what.notice);
    this.cancelFlash = this.deps.clock.after(ms, () => {
      this.flashed = undefined;
      this.emit();
    });
    this.emit();
  }

  private emit(): void {
    const state = this.state();
    const text = JSON.stringify(state);
    if (text === this.lastState) return;
    this.lastState = text;
    for (const listener of this.listeners) listener(state);
  }
}

/** Dictation: hold or toggle a key, speak, and the text goes into the window you were in. Everything outside the process is in `deps`. */
export function createDictation(deps: DictationDeps): Dictation {
  return new Runtime(deps);
}
