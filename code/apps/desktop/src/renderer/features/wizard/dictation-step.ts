import type { ModelCard, SpeechModelsView } from "../../../shared/speech-models/contract";
import { accuracyText, languageName, secondsText, sizeText } from "../../speech-text";

/** The languages the first screen lists; every other language is behind "Other language". */
export const FIRST_LANGUAGES = ["en", "de", "ar", "auto", "keyboard"] as const;

export type DictationPhase = "language" | "model" | "practice";

/** The language preselected on the first screen: the system language when dictation handles it, English otherwise. */
export function defaultLanguage(systemLocale: string, offered: readonly string[]): string {
  const code = systemLocale.toLowerCase().split(/[-_]/)[0] ?? "";
  return offered.includes(code) && code !== "auto" ? code : "en";
}

export interface LanguageChoice {
  language: string;
  title: string;
  model: ModelCard;
  /** "Uses Parakeet v3, 356 MB. Very fast. 1 wrong word in 18 (English test)." */
  detail: string;
  /** The model is already on this computer: nothing to download. */
  noDownload: boolean;
}

/** Ten seconds of speech that take longer than this to transcribe are called out on the language screen. */
const SLOW_SECONDS = 3;

const EXTRA: Record<string, string> = {
  keyboard: "Uses the language of the keyboard layout you type with. Falls back to automatic detection when it is unknown.", auto: "Slower, handles mixed languages. It can mistranscribe close languages." };

/** What the person is told about choosing a language: which model that picks, how big it is, and how good it is, with its test language. */
export function languageChoice(view: SpeechModelsView, language: string): LanguageChoice | undefined {
  // "keyboard" is resolved at dictation time, so the model is the one for automatic detection.
  const row = view.table.find((r) => r.language === (language === "keyboard" ? "auto" : language));
  const model = row && view.models.find((m) => m.id === row.recommended);
  if (!row || !model) return undefined;
  const speed = model.speedSeconds !== undefined && model.speedSeconds <= 1 ? "Very fast. " : "";
  const quality = model.accuracy ? `${accuracyText(model, language).replace(/^About /, "")}.` : "";
  const slow = model.speedSeconds !== undefined && model.speedSeconds > SLOW_SECONDS ? ` Slow on this computer: ${secondsText(model.speedSeconds).toLowerCase()} for ten seconds of speech.` : "";
  const detail = `Uses ${model.name}, ${sizeText(model.bytes)}. ${EXTRA[language] ?? `${speed}${quality}`}${slow}`.trim();
  return { language, title: languageName(language), model, detail, noDownload: model.installed };
}

export interface ChecklistRow {
  id: "microphone" | "hotkey" | "model";
  title: string;
  detail: string;
  ok: boolean;
  /** The button that fixes it, when there is one. */
  fix?: "fix-hotkey" | "download" | "open-mic-settings";
}

export interface ChecklistInput {
  mic: "granted" | "denied" | "prompt" | "unknown" | "none";
  hotkeyLabel: string;
  hotkeyReady: boolean;
  hotkeyFailed: boolean;
  modelName: string;
  modelBytes: number;
  modelInstalled: boolean;
}

function hotkeyDetail(i: ChecklistInput): string {
  if (i.hotkeyFailed) return `${i.hotkeyLabel} could not start. Another app may be using it.`;
  return i.hotkeyReady ? `${i.hotkeyLabel} is ready.` : "Not started yet.";
}

/** The live checklist of the welcome-back screen: what is ready and the one-click fix for what is not. */
export function checklist(i: ChecklistInput): ChecklistRow[] {
  return [
    {
      id: "microphone",
      title: "Microphone",
      ok: i.mic !== "denied" && i.mic !== "none",
      detail: i.mic === "denied" ? "Blocked. Allow microphone access for Speak Kit in your system settings." : i.mic === "none" ? "No microphone found. Plug one in or choose one in your system sound settings." : "Allowed. Speak Kit can hear your default microphone.",
      ...(i.mic === "denied" && { fix: "open-mic-settings" as const }),
    },
    {
      id: "hotkey",
      title: "Hotkey",
      ok: i.hotkeyReady && !i.hotkeyFailed,
      detail: hotkeyDetail(i),
      ...(!(i.hotkeyReady && !i.hotkeyFailed) && { fix: "fix-hotkey" as const }),
    },
    {
      id: "model",
      title: "Speech model",
      ok: i.modelInstalled,
      detail: i.modelInstalled ? `${i.modelName} is installed, ${sizeText(i.modelBytes)}.` : `${i.modelName} is not installed yet.`,
      ...(!i.modelInstalled && { fix: "download" as const }),
    },
  ];
}

/** Practice worked when something other than blanks landed in the field. */
export const practiceDone = (text: string): boolean => text.trim().length > 0;

export type PracticeStage = "waiting" | "failed" | "ready" | "listening" | "worked";

interface PracticeInput {
  hotkeyReady: boolean;
  hotkeyFailed: boolean;
  /** The dictation phase the main process reports. */
  phase: string;
  /** A press of the shortcut was seen since the practice opened (see `seenPress`). */
  pressed: boolean;
  text: string;
}

/** The phases in which a press of the shortcut is being handled. */
const BUSY = new Set(["recording", "locked", "transcribing", "pasting"]);

/** Latches once the shortcut starts a recording: the first press counts even when the words never land in the field. */
export const seenPress = (before: boolean, phase: string): boolean => before || BUSY.has(phase);

/** Where practice stands. "Your turn" is only shown once the listener is live, and success is a detected press that finished (or words in the field). */
export function practiceStage(i: PracticeInput): PracticeStage {
  if (i.hotkeyFailed) return "failed";
  if (!i.hotkeyReady) return "waiting";
  if (practiceDone(i.text)) return "worked";
  if (BUSY.has(i.phase)) return "listening";
  return i.pressed ? "worked" : "ready";
}

/** What Continue does on the language screen: the model is used from disk, or downloaded now (never before this press). */
export function afterLanguage(choice: LanguageChoice): "use" | "download" {
  return choice.model.installed ? "use" : "download";
}
