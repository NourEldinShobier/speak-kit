import type { DictationState } from "@speakkit/dictation";
import type { DictationConfig, Indicator } from "../../shared/dictation/settings";
import type { DictationOs, InsertResult } from "./os";
import type { Failure } from "./service-actions";
import type { HudAction } from "../../shared/dictation/channels";
import type { HudView } from "../../shared/dictation/contract";
import { hotkeyText, keyLabel } from "../../shared/dictation/keys";
import { errorView, hudViewFor, type ErrorContext } from "./hud-view";
import type { Hud } from "./hud";
import { drawn } from "./hud-place";
import { activeLocale, at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";

const SETTLE_MS = 150;
const READY_MS = 2000;
const STICKY_MS = 12_000;
/** A Pasted or Copied pill under the pointer stays; it goes this long after the pointer leaves. */
const HOVER_GRACE_MS = 1000;

interface Deps {
  hud(): Hud | undefined;
  hotkey(): string;
  /** The second-language shortcut. */
  secondHotkey?(): string;
  platform: NodeJS.Platform;
  canRetry(): boolean;
  /** Label of the key that cancels a toggled or locked recording. */
  cancelLabel?(): string;
  /** Dictated text goes to an online service. */
  online?(): boolean;
  /** The last insert ended with the text on the clipboard only. */
  insertedAsCopy(): boolean;
  /** The recording indicator is switched off: only what needs reading still shows. */
  indicator?(): Indicator;
  secureInput?(): boolean;
  /** The speech model is not loaded yet. */
  speechLoading?(): boolean;
  /** Why a missing speech model is missing (no connection, a read-only models folder). */
  why?(): ErrorContext;
}

const busy = (s: DictationState) => s.status === "recording" || s.status === "locked" || s.status === "transcribing" || s.status === "pasting";

/**
 * Decides what the HUD shows. A recording appears after a short settle time, so a tap that is discarded does not flash it; a failure with a button
 * stays until the person answers it (or twelve seconds pass), because the core clears its own error after four seconds.
 */
export class HudPresenter {
  readonly #d: Deps;
  #state: DictationState = { status: "idle" };
  #shown: HudView | null = null;
  #sticky: HudView | null = null;
  #startedAt = 0;
  #level = 0;
  #settle: NodeJS.Timeout | undefined;
  #sticking: NodeJS.Timeout | undefined;
  #ready: NodeJS.Timeout | undefined;
  #held: HudView | null = null;
  #release: NodeJS.Timeout | undefined;

  constructor(deps: Deps) {
    this.#d = deps;
  }

  get shown(): HudView | null {
    return this.#shown;
  }

  onState(state: DictationState): void {
    const wasRecording = this.#state.status === "recording" || this.#state.status === "locked";
    this.#state = state;
    if (state.status === "recording" || state.status === "locked") {
      if (!wasRecording) this.#startedAt = Date.now();
    } else this.#level = 0;
    this.#render();
  }

  /** The speech engine loaded or lost its model: a pill that says "Loading speech model" or "Transcribing" follows it. */
  onSpeechStatus(): void {
    if (this.#state.status === "transcribing") this.#render();
  }

  setLevel(level: number): void {
    this.#level = level;
    const view = this.#shown;
    if (view?.kind === "recording") this.#d.hud()?.update({ kind: "view", view: { ...view, level } });
  }

  /** The "Dictation ready" pill after dictation is turned on; it goes away by itself. */
  flashReady(): void {
    this.#show({ kind: "ready", hotkey: hotkeyText(this.#d.hotkey(), this.#d.platform) });
    this.#ready = setTimeout(() => this.#shown?.kind === "ready" && this.#show(null), READY_MS);
  }

  /** A failure that is not a dictation's own (the key hook died): shown like a failed dictation, for as long as one with a button. */
  alert(code: string, owner?: string): void {
    const view = errorView(code, false, { owner });
    this.#stick(view);
    this.#show(view);
  }

  /** A short message that is not about a recording (Paste last). */
  toast(text: string, tone: "ok" | "error" = "ok", icon: "alert-triangle" | "alert-circle" = "alert-triangle"): void {
    this.#flash(tone === "error" ? { kind: "error", text, icon } : { kind: "notice", text });
  }

  /** Shows a view for a moment, then goes back to what the state says. */
  #flash(view: HudView): void {
    clearTimeout(this.#ready);
    this.#show(view);
    this.#ready = setTimeout(() => this.#render(), READY_MS + 1000);
  }

  /** The second-language shortcut was pressed, but the speech model lacks that language: nothing is recorded. */
  secondUnsupported(code: string): void {
    const language = new Intl.DisplayNames([activeLocale()], { type: "language" }).of(code) ?? code;
    this.toast(at("hud.secondUnsupported", { language }), "error", "alert-circle");
  }

  /** The key of the take that is recording: the second one while it records in the second language. */
  #key(): string {
    const s = this.#state;
    return ((s.status === "recording" || s.status === "locked") && s.language && this.#d.secondHotkey?.()) || this.#d.hotkey();
  }

  /** A message with one button (Remember, Undo); it stays as long as a failure with a button does. */
  offer(text: string, action: { label: string; id: HudAction }): void {
    const view: HudView = { kind: "notice", text, action };
    this.#stick(view);
    this.#show(view);
  }

  /** The keyboard listener was rebuilt (after the lock screen or sleep): say so when a recording is still running. */
  reconnected(): void {
    if (this.#state.status !== "locked") return;
    this.#flash({ kind: "notice", text: at("hud.reconnected.title"), detail: at("hud.tapToFinish", { key: hotkeyText(this.#key(), this.#d.platform) }), icon: "microphone" });
  }

  /** The pointer is over (or left) the pill: a Pasted or Copied pill stays while it is over, and goes a second after it leaves. */
  hover(over: boolean): void {
    clearTimeout(this.#release);
    const v = this.#shown;
    if (over && (v?.kind === "pasted" || v?.kind === "copied")) this.#held = v;
    else if (!over && this.#held) this.#release = setTimeout(() => ((this.#held = null), this.#render()), HOVER_GRACE_MS);
  }

  dismiss(): void {
    this.#sticky = null;
    clearTimeout(this.#sticking);
    this.#show(null);
  }

  dispose(): void {
    for (const t of [this.#settle, this.#sticking, this.#ready, this.#release]) clearTimeout(t);
  }

  #render(): void {
    clearTimeout(this.#ready);
    const next = hudViewFor(this.#input());
    if (busy(this.#state)) {
      this.#clearSticky();
      this.#held = null;
    }
    if (next?.kind === "error" && next.action) this.#stick(next);
    const view = this.#held ?? this.#sticky ?? next;
    clearTimeout(this.#settle);
    if (view?.kind === "recording" && this.#shown?.kind !== "recording") this.#settle = setTimeout(() => this.#showRecording(view), SETTLE_MS);
    else this.#show(view);
  }

  /** What the view is made from, read at this moment. */
  #input(): Parameters<typeof hudViewFor>[0] {
    return {
      state: this.#state,
      hotkey: this.#key(),
      platform: this.#d.platform,
      startedAt: this.#startedAt,
      level: this.#level,
      insertedAsCopy: this.#d.insertedAsCopy(),
      secureInput: this.#d.secureInput?.() ?? false,
      speechLoading: this.#d.speechLoading?.() ?? false,
      canRetry: this.#d.canRetry(),
      online: this.#d.online?.() ?? false,
      ...this.#d.why?.(),
      ...(this.#d.cancelLabel && { cancelLabel: this.#d.cancelLabel() }),
    };
  }

  #showRecording(view: Extract<HudView, { kind: "recording" }>): void {
    if (this.#state.status === "recording" || this.#state.status === "locked") this.#show({ ...view, level: this.#level });
  }

  #stick(view: HudView): void {
    this.#sticky = view;
    clearTimeout(this.#sticking);
    this.#sticking = setTimeout(() => {
      this.#sticky = null;
      this.#render();
    }, STICKY_MS);
  }

  #clearSticky(): void {
    this.#sticky = null;
    clearTimeout(this.#sticking);
  }

  #show(view: HudView | null): void {
    if (view && !drawn(this.#d.indicator?.() ?? "bottom", view)) view = null;
    this.#shown = view;
    const hud = this.#d.hud();
    if (view) hud?.show({ kind: "view", view });
    else hud?.hide();
  }
}

/** The presenter of a dictation service: what it shows comes from the dictation OS, the config, the last failure and the last insert. */
export function createPresenter(h: {
  os(): DictationOs | undefined;
  cfg(): DictationConfig;
  failure: Failure;
  lastInsert(): InsertResult | undefined;
  speechReady(): boolean;
  why?(): ErrorContext;
}): HudPresenter {
  return new HudPresenter({
    hud: () => h.os()?.hud,
    hotkey: () => h.cfg().hotkey,
    secondHotkey: () => h.cfg().secondLanguageHotkey,
    platform: process.platform,
    indicator: () => h.cfg().indicator,
    canRetry: () => !!h.failure.clip,
    cancelLabel: () => keyLabel(h.cfg().cancelKey === "Escape" ? "Esc" : h.cfg().cancelKey),
    insertedAsCopy: () => h.lastInsert()?.status === "copied",
    speechLoading: () => !h.speechReady(),
    online: () => h.cfg().rewrite.enabled && h.cfg().rewriteWriter !== "local",
    ...(h.why && { why: h.why }),
    secureInput: () => {
      const r = h.lastInsert();
      return r?.status === "copied" && r.reason === "secure-input";
    },
  });
}

const READ_ONLY = /EROFS|EACCES|EPERM/;

/** Why the last speech-model download failed, as the HUD needs it: no connection, or a models folder that cannot be written. */
export function modelProblem(failure: { error: { kind: string; message: string; cause?: unknown } } | undefined): ErrorContext {
  const e = failure?.error;
  if (!e) return {};
  if (e.kind === "unreachable") return { offline: true };
  const text = `${e.message} ${(e.cause as { code?: string } | undefined)?.code ?? ""}`;
  return e.kind === "disk" && READ_ONLY.test(text) ? { modelsReadOnly: true } : {};
}
