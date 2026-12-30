import type { WebContents } from "electron";
import type { AudioStore, Dictation, DictationState } from "@speakkit/dictation";
import type { SpeechModels } from "../speech-models/service";
import { createSpeechParts, startSpeech } from "../speech-models/wiring";
import type { WriterParts } from "../speech-models/writer-wiring";
import type { DictationStatus, RecorderEvent } from "../../shared/dictation/contract";
import type { DictationServiceOptions } from "./service-options";
import type { RewriteProviders } from "./rewrite-providers";
import type { RewriteWriter } from "../../shared/dictation/settings";
import type { HistoryApi } from "./history-api";
import type { DictationConfig, DictationModelId, DictationPatch } from "../../shared/dictation/settings";
import type { Ctx } from "../context";
import { createHotkeys, type SwitchableHotkeys } from "./hotkey-source";
import type { HudPresenter } from "./hud-presenter";
import type { DictationOs, HudWindow, InsertResult } from "./os";
import { ModelManager, settle } from "./models";
import type { RecorderHost } from "./recorder";
import { clock, coreSettings, dictationStatus, isRecording, shortcutClash } from "./service-support";
import type { Failure, Parts } from "./service-parts";
import { buildCore } from "./service-core";
import { createShell } from "./service-shell";
import { createMic, createServiceOs, pageOf, sendStatus, watchPower } from "./service-os";
import { applyPatch, chooseModel, saveRest } from "./service-settings";
import { createHookFailure } from "./hook-failure";
import { createOutputSide } from "./service-output";
import { createRecovery, onRecordingStart, onStateChange } from "./service-extras";
import { startParts, stopParts, type StartParts } from "./service-lifecycle";
import { createThrottle } from "./throttle";
import type { Stt } from "./stt";
import { fakeStt, type FakeStt } from "./stt-fake";

export type { DictationServiceOptions } from "./service-options";

const PUSH_MS = 200;
/**
 * Dictation in the desktop app: the key hook, the microphone window, the speech engine, the HUD and the history, wired to the core and shown to
 * the Settings pages. Nothing runs (no hook, no microphone window, no model in memory) until the person turns dictation on.
 */
export class DictationService {
  readonly #ctx: Ctx;
  readonly #o: DictationServiceOptions;
  readonly #onChange: () => void;
  readonly stt: Stt;
  readonly fake: FakeStt | undefined;
  readonly models: ModelManager;
  readonly speech: SpeechModels;
  /** The rewrite pass's writer on this computer: the engine, the port the rewriter uses, and its file. */
  readonly writer: WriterParts;
  readonly presenter: HudPresenter;
  readonly controls: Parts["controls"];
  readonly history: Parts["history"];
  /** What the History page and the vocabulary files need beyond the count and the recent texts. */
  readonly records: HistoryApi;
  readonly #failure: Failure = { clip: undefined, error: "", replay: undefined };
  /** The buttons that act on the last dictation or the HUD: retry, open the sound settings, press a HUD button. */
  readonly actions: Parts["actions"];
  readonly ready: Promise<void>;
  /** Tests only: the microphone window refuses the microphone while this is set. */
  micDenied = false;
  os: DictationOs | undefined;
  core: Dictation | undefined;
  state: DictationState = { status: "idle" };
  #hotkeys: SwitchableHotkeys | undefined;
  #recorder: RecorderHost | undefined;
  #hudWindow: HudWindow | undefined;
  readonly #hook = createHookFailure({
    ready: () => this.ready,
    enabled: () => this.#cfg.enabled,
    alert: () => this.presenter.alert("hotkey-failed"),
    changed: () => this.#push(true),
    warn: (t, d) => this.#ctx.log.warn(t, d),
    restart: () => this.#start(false),
  });
  readonly mic = createMic({ recorder: () => this.#recorder, enabled: () => this.#cfg.enabled, setup: () => !this.#ctx.config.setupDone, parent: () => this.#o.parent() });
  #audio: AudioStore | undefined;
  readonly #output = createOutputSide({
    cfg: () => this.#cfg,
    hotkeys: () => this.#hotkeys,
    state: () => this.state,
    warn: (t, d) => this.#ctx.log.warn(t, d),
    duckingBlocked: () => !!this.#o.duckingBlocked?.(),
  });
  #recover: (() => void) | undefined;
  /** Tests only: what the scripted writer does with the next dictation. */
  fakeRewrite: "ok" | "hang" | "fail" = "ok";
  /** Tests only: the files the pickers return (null is a cancelled dialog). */
  readonly scriptedFiles: { open: string | null; save: string | null } = { open: null, save: null };
  #lastInsert: InsertResult | undefined;
  #resumeSpeech: (() => void) | undefined;
  #rejected: DictationStatus["rejected"];
  readonly #throttle = createThrottle(() => this.#send(), PUSH_MS);
  #stopPower: (() => void) | undefined;
  #stopSleep: (() => void) | undefined;
  #stopSpeech: (() => void) | undefined;

  constructor(ctx: Ctx, o: DictationServiceOptions, onChange: () => void) {
    this.#ctx = ctx;
    this.#o = o;
    this.#onChange = onChange;
    // SPEAKKIT_REAL_STT keeps the real engine in a test run (a manual check against the models on this computer).
    this.fake = __TEST_CODE__ && o.test && !o.stt && !process.env.SPEAKKIT_REAL_STT ? fakeStt() : undefined;
    const sp = createSpeechParts({ lib: { ModelManager, coreSettings, isRecording }, ctx, o, stt: o.stt ?? this.fake, svc: this, select: (id) => this.#choose(id), push: (soon) => this.#push(soon) });
    [this.stt, this.models, this.speech, this.writer] = [sp.stt, sp.models, sp.speech, sp.writer];
    const shell = createShell({
      svc: this,
      ctx,
      o,
      failure: this.#failure,
      hotkeys: () => this.#hotkeys,
      changed: () => this.#push(true),
      audio: () => this.#audio,
      lastInsert: () => this.#lastInsert,
      cleared: this.#output.cleared,
    });
    this.presenter = shell.presenter;
    ({ controls: this.controls, history: this.history, records: this.records, actions: this.actions } = shell.parts);
    // No key hook was ever built when this fails: turning dictation on cannot work either.
    this.ready = this.#init().catch((e) => {
      this.#ctx.log.error("dictation could not start", String(e));
      this.#hook.mark(true);
    });
  }

  /** The online writers, for the dialog that sets one up. */
  get providers(): RewriteProviders | undefined {
    return this.#o.providers;
  }
  get speechWriter(): RewriteWriter {
    return this.#cfg.speechWriter;
  }
  /** A new key or "Turn on" ends the pause after a failed online speech request. */
  resumeOnlineSpeech(): void {
    this.#resumeSpeech?.();
  }
  get rewriteWriter(): RewriteWriter {
    return this.#cfg.rewriteWriter;
  }
  get #cfg(): DictationConfig {
    return this.#ctx.config.dictation;
  }
  get supported(): boolean {
    return this.os?.supported ?? (process.platform === "win32" || process.platform === "darwin");
  }

  async #init(): Promise<void> {
    const page = pageOf(this.#o.distDir);
    const os = (this.os =
      this.#o.os ??
      (await createServiceOs({
        page,
        cfg: () => this.#cfg,
        onHudWindow: (w) => (this.#hudWindow = w),
        onTyping: (on) => this.#output.onTyping(on),
        warn: (t, d) => this.#ctx.log.warn(t, d),
      })));
    [this.#stopPower, this.#stopSleep] = watchPower({ resync: () => this.resync(), recorder: () => this.#recorder, mic: this.mic });
    this.#hotkeys = createHotkeys({ os: os.hotkey, now: clock.now, onFault: (e, recovered) => this.#hook.onFault(e, recovered), changed: () => this.#push(true) });
    this.controls.attach(this.#hotkeys);
    // The pause after a failed online speech request lives in the core's transcriber.
    const built = buildCore({
      ctx: this.#ctx,
      o: this.#o,
      svc: this,
      failure: this.#failure,
      os,
      hotkeys: this.#hotkeys,
      page,
      onMicEvent: (e) => this.#onMicEvent(e),
      inserted: (r) => (this.#lastInsert = r),
      onPromptDropped: () => this.records.setPromptDropped(true),
    });
    ({ recorder: this.#recorder, core: this.core, audio: this.#audio } = built);
    this.#resumeSpeech = built.resumeSpeech;
    this.#output.attach(built.spool);
    this.#recover = createRecovery({ spool: built, core: () => this.core, presenter: this.presenter, warn: (t, d) => this.#ctx.log.warn(t, d) });
    this.core.subscribe((s) => this.#onState(s));
    await this.core.ready();
    await Promise.all([this.models.refresh(), this.history.refresh(), this.records.refreshKey()]);
    this.#stopSpeech = startSpeech(this.speech, os, { dictationOn: () => this.#cfg.enabled, followsKeyboard: () => this.#cfg.language === "keyboard" });
    if (this.#cfg.enabled) await this.#enable(true, true);
  }

  #onState(s: DictationState): void {
    if (isRecording(this.state) && !isRecording(s)) this.speech.recordingEnded();
    // A model released while idle starts loading as soon as the person starts talking, so the load overlaps the recording.
    if (!isRecording(this.state) && isRecording(s)) onRecordingStart(this.models, this.writer.engine, this.#cfg);
    onStateChange({ prev: this.state, next: s, cfg: this.#cfg, failure: this.#failure, recorder: this.#recorder, hotkeys: this.#hotkeys, typing: this.#output.typing(), now: Date.now() });
    this.#output.onState(this.state, s);
    this.state = s;
    if (s.status === "idle" && s.notice) void this.history.refresh();
    this.presenter.onState(s);
    this.#push(true);
  }

  // ---- status ------------------------------------------------------------------------------------------------

  status(): DictationStatus {
    return dictationStatus({
      supported: this.supported,
      config: this.#cfg,
      hotkeyReady: this.#hotkeys?.active ?? false,
      hotkeyFailed: this.#hook.failed,
      state: this.state,
      models: this.models,
      historyCount: this.history.count,
      notes: this.records.parts(),
      paused: this.controls.paused,
      readerShortcuts: { ...this.#ctx.config.shortcuts },
      rejected: this.#rejected,
      micOwner: this.#o.micOwner?.(),
      mic: this.mic.status,
      devices: this.mic.devices,
      last: this.#failure.last,
      canRetry: !!this.#failure.clip,
    });
  }

  #onMicEvent(e: RecorderEvent): void {
    const { changed, silent } = this.mic.handle(e);
    if (silent) this.#failure.error = "mic-silent";
    if (changed) this.#push(true);
  }

  #send(): void {
    sendStatus(this.#o.parent()?.webContents, this);
    this.#onChange();
  }

  /** Download progress arrives many times a second; the window gets a few updates a second. */
  #push = (soon = false): void => this.#throttle.push(soon);

  // ---- settings, enabling, models ----------------------------------------------------------------------------

  #choose(id: DictationModelId): void {
    chooseModel(this, id, this.#cfg);
    this.#ctx.saveConfig();
  }

  async patchSettings(patch: DictationPatch): Promise<DictationStatus> {
    await this.ready;
    const { model, ...rest } = patch;
    // A shortcut another one already uses is refused before anything is saved; the page shows which one.
    this.#rejected = shortcutClash(this.#cfg, rest, this.#ctx.config.shortcuts);
    if (this.#rejected) return this.status();
    saveRest(this.#cfg, patch, this.records);
    if (model && model !== this.#cfg.model) await this.models.switchTo(model); // only an installed model can be chosen
    applyPatch({ svc: this, cfg: this.#cfg, saveConfig: () => this.#ctx.saveConfig(), hotkeys: this.#hotkeys }, patch);
    this.#push(true);
    return this.status();
  }

  /** Starts the hotkey again after what blocked it was fixed (a permission was allowed). */
  retryHotkey = (permitted: boolean): Promise<void> => this.#hook.retry(permitted);

  async setEnabled(on: boolean): Promise<DictationStatus> {
    await this.ready;
    if (on && !this.supported) return this.status();
    if (on && !this.core) {
      // The key hook could not be built at start-up: saying "on" would only save a setting that does nothing.
      this.#hook.set(true);
      return this.status();
    }
    this.#cfg.enabled = on;
    this.#ctx.saveConfig();
    await this.#enable(on, false);
    return this.status();
  }

  async #enable(on: boolean, quiet: boolean): Promise<void> {
    if (!this.core || !this.#hotkeys) return;
    if (on) await this.#start(quiet);
    else await this.#stop();
    this.#push(true);
  }

  async #start(quiet: boolean): Promise<void> {
    const parts = this.#running();
    if (this.supported && parts) await startParts(parts, { quiet, idleMinutes: () => this.#ctx.config.engines.idleMinutes });
  }

  async #stop(): Promise<void> {
    await stopParts({
      core: this.core,
      hotkeys: this.#hotkeys,
      hook: this.#hook,
      recorder: this.#recorder,
      mic: this.mic,
      presenter: this.presenter,
      os: this.os,
      models: this.models,
      writer: this.writer.engine,
    });
  }

  /** The parts a start needs, once they are built. */
  #running(): StartParts | undefined {
    const [core, hotkeys] = [this.core, this.#hotkeys];
    if (!core || !hotkeys) return undefined;
    const { models, mic, presenter, os } = this;
    return { core, hotkeys, models, mic, presenter, os, hook: this.#hook, recorder: this.#recorder, recover: this.#recover, writer: this.writer.engine, cfg: () => this.#cfg };
  }

  async download(id: DictationModelId): Promise<DictationStatus> {
    await this.ready;
    await this.models.download(id);
    return this.status();
  }

  async cancelDownload(): Promise<DictationStatus> {
    await this.models.cancel();
    return this.status();
  }

  // ---- history, retry, HUD buttons ---------------------------------------------------------------------------

  /** The HUD window when `contents` is its page: only it may press the HUD buttons. */
  hudOf = (contents: WebContents): HudWindow | undefined => (this.#hudWindow?.owns?.(contents) ? this.#hudWindow : undefined);

  /** Key releases may have gone to another desktop while the screen was locked or the computer slept. */
  resync(): void {
    this.os?.hotkey.resync();
    this.presenter.reconnected();
  }

  toggle(): void {
    void this.setEnabled(!this.#cfg.enabled);
  }

  /** Resolves once the newest dictation is saved to the history; the app waits for it before it quits. */
  async flush(): Promise<void> {
    await this.ready;
    await this.core?.flush();
  }

  async dispose(): Promise<void> {
    this.#hotkeys?.dispose(); // first: the app may exit before the rest finishes, and the mouse must not keep its buttons diverted
    this.#stopSpeech?.();
    this.speech.dispose();
    this.#throttle.dispose();
    await this.#output.dispose();
    this.#stopPower?.();
    this.#stopSleep?.();
    this.presenter.dispose();
    await this.ready;
    this.core?.dispose();
    this.#hotkeys?.enable(false);
    this.#recorder?.dispose();
    await this.os?.dispose();
    await settle(this.stt.unload());
    await this.writer.dispose();
  }
}
