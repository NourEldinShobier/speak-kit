import type { DictationState } from "@speakkit/dictation";
import { hotkeyText } from "../../shared/dictation/keys";
import type { HudView } from "../../shared/dictation/contract";
import { at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";

export interface HudInput {
  state: DictationState;
  hotkey: string;
  /** Decides the key names: "Ctrl Alt" or "Control Option". */
  platform: NodeJS.Platform;
  /** When the current recording began (the HUD counts up from it). */
  startedAt: number;
  level: number;
  /** The last insert ended with the text on the clipboard only, whatever the plan said. */
  insertedAsCopy: boolean;
  /** That copy was forced by secure keyboard input (a password field, or an app that left Secure Keyboard Entry on), which blocks synthesized keys. */
  secureInput?: boolean;
  /** A failed recording is kept, so "Try again" can work. */
  canRetry: boolean;
  /** Key that cancels a toggled or locked recording, as a label. */
  cancelLabel?: string;
  /** Dictated text is tidied by an online service. */
  online?: boolean;
  /** The speech model is not loaded yet, so a recording that was handed over waits for it. */
  speechLoading?: boolean;
  /** The speech model is missing and the download failed for lack of a connection: the first run needs the internet once. */
  offline?: boolean;
  /** The speech model is missing and the models folder cannot be written (a build run from a read-only install): only the installed app can add it. */
  modelsReadOnly?: boolean;
}

/** What the core could not tell the HUD in an error code: why a missing model is missing. */
export interface ErrorContext {
  offline?: boolean;
  modelsReadOnly?: boolean;
}

const E = (text: string, icon: Extract<HudView, { kind: "error" }>["icon"], action?: Extract<HudView, { kind: "error" }>["action"]): Extract<HudView, { kind: "error" }> => ({
  kind: "error",
  text,
  icon,
  ...(action && { action }),
});

type Icon = Extract<HudView, { kind: "error" }>["icon"];
type Button = NonNullable<Extract<HudView, { kind: "error" }>["action"]>;
const sound = (): Button => ({ label: at("hud.soundSettings"), id: "sound-settings" });
const retryDownload = (): Button => ({ label: at("hud.retry"), id: "download" });
const tryAgain = (): Button => ({ label: at("hud.tryAgain"), id: "retry" });

/** One sentence, or a title over the next step. */
type Words = string | [title: string, detail: string];
const two = (key: "hud.err.focus" | "hud.err.insert" | "hud.err.modelLoading" | "hud.err.modelReadOnly"): Words => [at(`${key}.title`), at(`${key}.detail`)];

/** Words, icon and button of each error; a button of "retry" shows only while there is a recording to retry. */
const ERRORS = (): Record<string, [words: Words, icon: Icon, action?: Button]> => ({
  "mic-denied": [at("hud.err.micDenied"), "microphone-off", sound()],
  "mic-missing": [at("hud.err.micMissing"), "microphone-off", sound()],
  "mic-busy": [at("hud.err.micBusy"), "microphone-off"],
  "mic-silent": [at("hud.err.micSilent"), "microphone-off", sound()],
  "mic-in-use": [at("hud.err.micInUse"), "microphone-off"],
  "focus-failed": [two("hud.err.focus"), "alert-triangle", { label: at("hud.copy"), id: "copy-last" }],
  "model-missing": [at("hud.err.modelMissing"), "download", { label: at("hud.download"), id: "download" }],
  "needs-internet": [at("hud.err.needsInternet"), "download", retryDownload()],
  "model-readonly": [two("hud.err.modelReadOnly"), "download"],
  "model-loading": [two("hud.err.modelLoading"), "download", tryAgain()],
  "model-failed": [at("hud.err.modelFailed"), "alert-triangle", tryAgain()],
  "transcribe-failed": [at("hud.err.transcribe"), "alert-triangle", tryAgain()],
  "password-field": [at("hud.err.password"), "lock"],
  "insert-failed": [two("hud.err.insert"), "alert-triangle", { label: at("hud.tryAgain"), id: "paste-again" }],
  "hotkey-failed": [at("hud.err.hotkey"), "alert-triangle"],
});

/** Why a missing model cannot be fetched now, when there is a reason. */
function missingModelCode(why: ErrorContext): string {
  if (why.modelsReadOnly) return "model-readonly";
  return why.offline ? "needs-internet" : "model-missing";
}

/** Words and buttons for each error the core can end in. */
export function errorView(code: string, canRetry: boolean, from: { owner?: string | undefined; why?: ErrorContext } = {}): HudView {
  const { owner, why = {} } = from;
  // Mic in use is information, not a failure: an info chip, text only, no button (N-HUD1).
  if (code === "mic-in-use") return { kind: "notice", text: owner ? at("hud.err.micInUseBy", { owner }) : at("hud.err.micInUse") };
  if (code === "model-missing") code = missingModelCode(why);
  const [words, icon, action] = ERRORS()[code] ?? [at("hud.err.other"), "alert-triangle"];
  const button = action?.id === "retry" && !canRetry ? undefined : action;
  return typeof words === "string" ? E(words, icon, button) : { ...E(words[0], icon, button), detail: words[1] };
}

/** The words for an error and whether Try again can run the last take again, for the Settings page. */
export function failureLine(code: string, canRetry: boolean, owner?: string): { text: string; retry: boolean } {
  const v = errorView(code, canRetry, { owner });
  return v.kind === "error" || v.kind === "notice" ? { text: v.detail ? `${v.text}. ${v.detail}` : v.text, retry: v.action?.id === "retry" } : { text: at("hud.err.other"), retry: false };
}

/** The short message after a dictation ended (or none). */
function idleView(notice: Extract<DictationState, { status: "idle" }>["notice"], insertedAsCopy: boolean, secureInput = false): HudView | null {
  if (!notice) return null;
  if (notice.kind === "inserted") return insertedAsCopy ? { kind: "copied", reason: secureInput ? "secure-input" : "clipboard" } : { kind: "pasted" };
  if (notice.kind === "copied") return { kind: "copied", reason: notice.reason === "elevated" ? "elevated" : "clipboard" };
  if (notice.kind === "cancelled") return { kind: "notice", text: at("hud.cancelled"), icon: "cancelled", ...(notice.undoable && { action: { label: at("hud.undo"), id: "undo-cancel" as const } }) };
  return { kind: "notice", text: at("hud.noSpeech"), icon: "no-speech" };
}

function transcribingView(i: HudInput, s: Extract<DictationState, { status: "transcribing" }>): HudView {
  if (s.online) return { kind: "transcribing", sending: { service: s.online === "groq" ? "Groq" : "OpenAI", id: "cancel-send", ...(i.cancelLabel && { key: i.cancelLabel }) } };
  const online = i.online && { online: true as const };
  if (s.rewriting) return { kind: "transcribing", skip: { label: at("hud.skip"), id: "skip-rewrite", ...(i.cancelLabel && { key: i.cancelLabel }) }, ...online };
  return { kind: "transcribing", ...(i.speechLoading && { loading: true as const }), ...online };
}

function recordingView(i: HudInput, s: Extract<DictationState, { status: "recording" | "locked" }>): HudView {
  const locked = s.status === "locked" || s.mode === "toggle";
  return {
    kind: "recording",
    locked,
    startedAt: i.startedAt,
    level: i.level,
    hotkey: hotkeyText(i.hotkey, i.platform),
    ...(locked && i.cancelLabel && { cancel: i.cancelLabel }),
    ...(i.online && { online: true as const }),
    ...(s.language && { language: s.language }),
  };
}

/** What the HUD shows for a dictation state, or null when it should be hidden. Idle with nothing to say hides. */
export function hudViewFor(i: HudInput): HudView | null {
  const s = i.state;
  switch (s.status) {
    case "recording":
    case "locked":
      return recordingView(i, s);
    case "transcribing":
      return transcribingView(i, s);
    case "pasting":
      return { kind: "transcribing", ...(i.online && { online: true as const }) };
    case "error":
      return errorView(s.code, i.canRetry, { owner: s.owner, why: { ...(i.offline && { offline: true }), ...(i.modelsReadOnly && { modelsReadOnly: true }) } });
    case "idle":
      return idleView(s.notice, i.insertedAsCopy, i.secureInput);
    default:
      return s satisfies never;
  }
}
