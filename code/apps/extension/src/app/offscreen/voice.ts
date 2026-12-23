import type { VoiceChatProvider, VoiceDown, VoicePage, VoiceProblem, VoiceView } from "@speakkit/protocol";
import {
  IdleTimer,
  LinkFailure,
  MicLease,
  OPENAI_BASE,
  SESSION_CAP_USD,
  SingleSession,
  Spend,
  buildInstructions,
  initialView,
  isLive,
  openLink,
  reduceVoice,
  voiceStatus,
  type PageText,
  type VoiceEvent,
  type VoiceLink,
} from "../../features/voicechat";
import type { FromOffscreen, ToOffscreen, VoiceCommand } from "../../shared/internal";
import { ignore } from "../../shared/ignore";
import { holdWorker } from "./link";
import { openMicrophone } from "./mic";
import { Trace, exposeVoice, simulatedMicError, testValue } from "./test-hooks";

/**
 * The voice session of the extension. It lives in the offscreen document because that page can hold the microphone and play the
 * model's voice without a visible window. One session at a time (SingleSession); every way out goes through `teardown`, which
 * releases the microphone and closes the peer connection.
 */
const RECONNECT_MS = [800, 1500, 3000, 5000, 8000];
const LEVEL_MS = 70;
const MIC_WAIT_MS = 120_000;
/** Chrome stops an idle service worker after 30 s; a message from here every 20 s keeps it, and so the page's port to it, alive for the whole conversation. */
const BEAT_MS = 20_000;
/** Problems a reconnect attempt may recover from; the rest end the conversation. */
const RETRYABLE = new Set<VoiceProblem>(["offline", "unavailable", "rate-limited", "app-not-running"]);

const post = (tabId: number, sid: number, msg: Extract<FromOffscreen, { kind: "voice" }>["msg"]) => {
  chrome.runtime.sendMessage({ from: "offscreen", kind: "voice", tabId, sid, msg } satisfies FromOffscreen).catch(ignore); // the worker is restarting; it ends orphans itself
};

/** Tests shorten the quiet time (ms), the warning (s) and the hard cap (ms): "600,3,5000". */
const quiet = testValue("idle")?.split(",").map(Number);

class Session {
  /** Speak Kit's voice is muted by the user; survives a reconnect. */
  private deaf = false;
  view: VoiceView = initialView();
  /** The bill of the conversation, over every connection it used, with the soft cost cap. */
  private readonly spend = new Spend(Number(testValue("cap")) || SESSION_CAP_USD, {
    playing: () => this.view.phase === "speaking",
    warn: () => {
      this.idle.stop();
      this.link?.send(false);
      this.dispatch({ t: "cost-limit" });
    },
    end: () => this.finish({ t: "end" }),
  });
  private readonly lease = new MicLease(() => this.app());
  private link: VoiceLink | undefined;
  private stream: MediaStream | undefined;
  /** What the person agreed to when they started; every connection of the conversation uses it. */
  private provider: VoiceChatProvider | undefined;
  private page: PageText = { instructions: "" };
  /** the page the model has */
  private told: PageText | undefined;
  private dead = false;
  private levels: ReturnType<typeof setInterval> | undefined;
  private lastLevel = -1;
  private micAnswer: ((ok: boolean) => void) | undefined;
  private readonly idle = new IdleTimer(
    {
      warn: (secondsLeft) => {
        this.link?.send(false);
        this.dispatch({ t: "idle-warning", secondsLeft });
      },
      end: () => this.finish({ t: "end" }),
    },
    { idleMs: quiet?.[0], warnS: quiet?.[1], capMs: quiet?.[2] },
  );
  /** Holds the port to the worker (its heartbeat keeps the worker awake; if it goes away anyway the microphone is released at once). */
  private letGo: (() => void) | undefined;
  beats = 0;

  readonly tabId: number;
  readonly sid: number;
  private readonly cfg: { port: number; token: string };
  private readonly onOver: () => void;
  private readonly onClosed: () => void;
  constructor(id: { tabId: number; sid: number }, cfg: { port: number; token: string }, on: { over: () => void; closed: () => void }) {
    this.tabId = id.tabId;
    this.sid = id.sid;
    this.cfg = cfg;
    this.onOver = on.over;
    this.onClosed = on.closed;
  }

  private app = () => ({ fetch: ((i, init) => fetch(i, init)) as typeof fetch, ...this.cfg });

  private emit(m: VoiceDown) {
    if (!this.dead || m.t === "view") post(this.tabId, this.sid, m);
  }

  dispatch(e: VoiceEvent) {
    const before = this.view;
    this.view = reduceVoice(before, e);
    if (this.view === before) return;
    if (e.t === "speech-start" || e.t === "audio-start" || e.t === "connected") this.idle.touch();
    this.publish();
    if (this.view.phase === "ended") this.teardown();
  }

  /** Sends the view with what the conversation cost so far (the page shows it when the conversation ends, whoever ends it). */
  private publish() {
    this.emit({ t: "view", view: { ...this.view, usage: this.spend.usage() } });
  }

  /** Ends the conversation with `e` and closes everything. */
  finish(e: VoiceEvent) {
    this.dispatch(e);
    if (this.view.phase !== "ended") this.dispatch({ t: "end" });
  }
  private fail = (problem: VoiceProblem) => this.finish({ t: "problem", problem });

  async start(page: VoicePage, provider: VoiceChatProvider | undefined) {
    this.letGo = holdWorker(
      Number(testValue("beat")) || BEAT_MS,
      () => this.teardown(),
      () => this.beats++,
    );
    this.emit({ t: "view", view: this.view });
    if (!provider) return this.fail(await this.whyUnknown());
    this.provider = provider;
    const ctx = buildInstructions(page, provider);
    if (!ctx.ok) return this.fail(ctx.problem);
    this.page = ctx;
    const link = this.open(provider);
    const refused = await link.prepare();
    if (this.dead) return;
    if (refused) return this.fail(refused);
    const stream = await this.microphone();
    if (!stream || this.dead) return stream?.getTracks().forEach((t) => t.stop());
    this.stream = stream;
    for (const t of stream.getAudioTracks()) t.enabled = !this.view.muted; // muted while Chrome was still asking
    this.lease.start();
    for (const t of stream.getAudioTracks()) t.addEventListener("ended", () => void this.micEnded()); // unplugged, or the permission was taken back
    const problem = await this.connect(link);
    if (this.dead) return;
    if (problem) this.fail(problem);
    else this.ready();
  }

  /** The page could not ask the app which provider is chosen, so nobody was told who gets their voice: nothing starts, even if the app answers by now. */
  private async whyUnknown(): Promise<VoiceProblem> {
    const s = await voiceStatus(this.app());
    return s.ok ? "unavailable" : s.problem;
  }

  /** The microphone stopped by itself: Chrome's permission says whether it was taken back ("blocked") or the device went away ("missing"). */
  private async micEnded() {
    if (this.dead) return;
    const state = await navigator.permissions.query({ name: "microphone" as PermissionName }).then((p) => p.state, ignore);
    this.fail(state === "denied" ? "mic-blocked" : "mic-missing");
  }

  /** A new connection with the chosen provider; it adds its cost to the bill of the conversation. */
  private open(provider: VoiceChatProvider): VoiceLink {
    const bill = this.spend.link();
    const link = openLink(
      provider,
      {
        event: (e) => {
          if (this.link !== link) return;
          if (e.t === "audio-stop") this.spend.audioStopped();
          this.dispatch(e);
        },
        cost: (usd) => {
          if (this.dead) return;
          bill(usd);
          this.publish(); // the page keeps the cost to show when the conversation ends
        },
        problem: (p) => this.link === link && this.fail(p),
        lost: () => this.link === link && void this.recover(),
      },
      { app: this.app, openAiBase: testValue("base") ?? OPENAI_BASE, trace: __TEST__ ? this.trace : undefined },
    );
    link.deafen(this.deaf);
    this.link = link;
    return link;
  }

  /** Connects with the page as it is now. Resolves to the problem when it fails. */
  private async connect(link: VoiceLink): Promise<VoiceProblem | undefined> {
    this.told = this.page;
    if (this.view.muted || this.spend.capped) link.send(false); // before it has a connection: nothing may be sent from the first moment
    try {
      await link.connect(this.stream!, this.page);
    } catch (e) {
      void link.close();
      return e instanceof LinkFailure ? e.problem : "unavailable";
    }
    return undefined;
  }

  private ready() {
    this.link?.send(!this.view.muted && !this.spend.capped);
    this.dispatch({ t: "connected" });
    if (this.spend.capped) this.dispatch({ t: "cost-limit" }); // opening this connection reached the cap; the end is already set
    else this.idle.touch();
    this.levels ??= setInterval(() => this.sendLevel(), LEVEL_MS);
    if (this.told !== this.page) this.setPage(this.page); // it changed while this connection was being made
  }

  readonly trace = new Trace();

  /** The connection dropped, or the provider needs a new one for another page: same provider, same microphone, up to five tries. */
  private async recover() {
    if (this.dead || !this.provider) return;
    void this.link?.close();
    this.link = undefined;
    for (;;) {
      this.dispatch({ t: "lost" });
      if (this.dead || this.view.phase !== "reconnecting") return;
      await new Promise((r) => setTimeout(r, Number(testValue("retry")) || RECONNECT_MS[(this.view.attempt ?? 1) - 1]));
      if (this.dead) return;
      const link = this.open(this.provider);
      const problem = (await link.prepare()) ?? (this.dead ? undefined : await this.connect(link));
      if (this.dead) return;
      if (!problem) return this.ready();
      void link.close();
      if (!RETRYABLE.has(problem)) return this.fail(problem);
    }
  }

  /** The page the conversation is about from now on. While a connection is being made it is only kept: that connection takes it. */
  private setPage(page: PageText) {
    this.page = page;
    if (this.view.phase === "connecting" || this.view.phase === "reconnecting") return;
    this.told = page;
    try {
      if (this.link && !this.link.setPage(page)) void this.recover();
    } catch (e) {
      this.fail(e instanceof LinkFailure ? e.problem : "unavailable");
    }
  }

  private sendLevel() {
    const link = this.link;
    const p = this.view.phase;
    if (!link || this.view.muted || !(p === "listening" || p === "speaking" || p === "idle")) return;
    const v = Math.round(link.level(p === "speaking" ? "out" : "mic") * 50) / 50;
    if (v === this.lastLevel) return;
    this.lastLevel = v;
    if (__TEST__ && p === "speaking") this.trace.outPeak = Math.max(this.trace.outPeak, v);
    this.emit({ t: "level", v });
  }

  private async microphone(): Promise<MediaStream | undefined> {
    const got = await openMicrophone({ fake: simulatedMicError, askWindow: () => this.askMicWindow() });
    if (typeof got !== "string") return got;
    if (!this.dead) this.fail(got);
    return undefined;
  }

  /** Opens the permission window (the worker does) and waits for its answer, which is "blocked" when it never comes or the session ends first. */
  private askMicWindow() {
    post(this.tabId, this.sid, { t: "need-mic" });
    return new Promise<boolean>((res) => {
      this.micAnswer = res;
      setTimeout(() => res(false), MIC_WAIT_MS);
    }).finally(() => (this.micAnswer = undefined));
  }

  command(c: VoiceCommand) {
    if (c.t === "mic") this.micAnswer?.(c.ok);
    else if (c.t === "mute") {
      this.dispatch({ t: "mute", on: c.on });
      this.link?.send(!c.on && isLive(this.view));
    } else if (c.t === "deafen") {
      this.deaf = c.on;
      this.link?.deafen(c.on);
    } else if (c.t === "keep-going") {
      this.dispatch({ t: "keep-going" });
      this.link?.send(!this.view.muted);
      this.idle.touch();
    } else if (c.t === "update") {
      const ctx = buildInstructions(c.page, this.provider);
      if (!ctx.ok) return this.fail(ctx.problem);
      this.setPage(ctx);
    } else if (c.t === "end") this.finish({ t: "end" });
  }

  /** Test hooks. */
  micLive = () => this.stream?.getAudioTracks().filter((t) => t.readyState === "live").length ?? 0;
  bytesSent = () => this.link?.bytesSent() ?? Promise.resolve(0);
  /** Test hook: the microphone device went away. */
  unplug = () => this.stream?.getAudioTracks().forEach((t) => t.dispatchEvent(new Event("ended")));

  /** Releases the microphone, the peer connection and every timer at once; `closed` is reported only when the goodbye to the provider has had its time, because the worker then closes this document. Safe to call twice. */
  teardown() {
    if (this.dead) return;
    this.dead = true;
    this.idle.stop();
    this.spend.stop();
    clearInterval(this.levels);
    this.letGo?.();
    this.lease.stop();
    this.micAnswer?.(false);
    const goodbye = this.link?.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.link = this.stream = undefined;
    this.onOver();
    if (goodbye) void goodbye.finally(this.onClosed);
    else this.onClosed();
  }
}

const slot = new SingleSession();
let current: Session | undefined;
/** The session that ended last (test hooks read its trace). */
let last: Session | undefined;
/** Conversations that are over and still say goodbye: a second "end" for one must not report it closed too early. */
const leaving = new Set<number>();

/** Ends the current session, whoever owns it (the document is going away, or the worker lost track of it). */
export function endVoice() {
  current?.teardown();
}

export function onVoice(msg: Extract<ToOffscreen, { voice: VoiceCommand }>) {
  const { voice: c, tabId } = msg;
  if (c.t === "start") {
    const evicted = slot.claim(tabId);
    if (evicted !== undefined && current) post(evicted, current.sid, { t: "view", view: { phase: "ended", muted: false } });
    current?.teardown(); // the same tab starting again, or another tab taking over
    const s = new Session({ tabId, sid: msg.sid }, msg.cfg ?? { port: 0, token: "" }, {
      over: () => {
        if (current === s) current = undefined;
        slot.release(tabId);
        leaving.add(msg.sid);
      },
      closed: () => {
        leaving.delete(msg.sid);
        post(tabId, msg.sid, { t: "closed" });
      },
    });
    current = last = s;
    void s.start(c.page, c.provider);
  } else if (current && current.sid === msg.sid && (c.t === "mic" || current.tabId === tabId)) current.command(c); // the microphone window names the conversation that asked
  else if (c.t === "end" && !leaving.has(msg.sid)) post(tabId, msg.sid, { t: "closed" });
}

if (__TEST__) exposeVoice({ current: () => current, last: () => current ?? last, tab: () => slot.tab });
