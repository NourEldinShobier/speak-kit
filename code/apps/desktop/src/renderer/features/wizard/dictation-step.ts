import type { ModelCard, SpeechModelsView } from "../../../shared/speech-models/contract";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/speech";
import { accuracyText, languageName, secondsText, sizeText } from "../../speech-text";

/** The languages the first screen lists; every other language is behind "Other language". */
export const FIRST_LANGUAGES = ["en", "de", "ar", "auto", "keyboard"] as const;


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

const EXTRA_KEYS = { keyboard: "st.extraKeyboard", auto: "st.extraAuto" } as const;

/** What the person is told about choosing a language: which model that picks, how big it is, and how good it is, with its test language. */
export function languageChoice(view: SpeechModelsView, language: string): LanguageChoice | undefined {
  // "keyboard" is resolved at dictation time, so the model is the one for automatic detection.
  const row = view.table.find((r) => r.language === (language === "keyboard" ? "auto" : language));
  const model = row && view.models.find((m) => m.id === row.recommended);
  if (!row || !model) return undefined;
  const speed = model.speedSeconds !== undefined && model.speedSeconds <= 1 ? at("st.veryFast") : "";
  const quality = model.accuracy ? `${accuracyText(model, language, true)}.` : "";
  const slow = model.speedSeconds !== undefined && model.speedSeconds > SLOW_SECONDS ? at("st.slowHere", { time: secondsText(model.speedSeconds, true) }) : "";
  const extra = language in EXTRA_KEYS ? at(EXTRA_KEYS[language as keyof typeof EXTRA_KEYS]) : [speed, quality].filter(Boolean).join(" ");
  const detail = [at("st.langUses", { model: model.name, size: sizeText(model.bytes) }), extra, slow].filter(Boolean).join(" ");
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
  if (i.hotkeyFailed) return at("st.chkKeyFailed", { key: i.hotkeyLabel });
  return i.hotkeyReady ? at("st.chkKeyReady", { key: i.hotkeyLabel }) : at("st.chkKeyIdle");
}

function micDetail(mic: ChecklistInput["mic"]) {
  if (mic === "denied") return "st.chkMicBlocked";
  return mic === "none" ? "st.chkMicNone" : "st.chkMicOk";
}

/** The live checklist of the welcome-back screen: what is ready and the one-click fix for what is not. */
export function checklist(i: ChecklistInput): ChecklistRow[] {
  return [
    {
      id: "microphone",
      title: at("setup.microphone"),
      ok: i.mic !== "denied" && i.mic !== "none",
      detail: at(micDetail(i.mic)),
      ...(i.mic === "denied" && { fix: "open-mic-settings" as const }),
    },
    {
      id: "hotkey",
      title: at("st.hotkey"),
      ok: i.hotkeyReady && !i.hotkeyFailed,
      detail: hotkeyDetail(i),
      ...(!(i.hotkeyReady && !i.hotkeyFailed) && { fix: "fix-hotkey" as const }),
    },
    {
      id: "model",
      title: at("st.speechModel"),
      ok: i.modelInstalled,
      detail: i.modelInstalled ? at("st.chkModelOk", { name: i.modelName, size: sizeText(i.modelBytes) }) : at("st.chkModelNo", { name: i.modelName }),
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
