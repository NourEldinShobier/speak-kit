import type { VoiceChatCompany } from "@speakkit/protocol";
import type { VoiceChatKeyStatus, VoiceChatSaveResult, VoiceChatTestResult } from "../../../shared/voice-chat";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/voices";

export interface Notice {
  tone: "ok" | "error" | "info";
  text: string;
}

export const COMPANY_NAMES: Record<VoiceChatCompany, string> = { openai: "OpenAI", google: "Google" };

export interface CardState {
  /** Whose key this is. */
  company: VoiceChatCompany;
  /** Null until main answered. */
  status: VoiceChatKeyStatus | null;
  /** What is being typed. The only place the renderer ever holds a key; cleared on save. */
  draft: string;
  reveal: boolean;
  /** The one operation in flight; its result is the only one the card accepts. */
  busy: "save" | "test" | "remove" | null;
  notice: Notice | null;
  /** The notice is about the key itself, so the field gets the red edge. */
  badKey: boolean;
}

export type CardAction =
  | { type: "loaded"; status: VoiceChatKeyStatus }
  | { type: "draft"; text: string }
  | { type: "reveal" }
  | { type: "invalid" }
  | { type: "busy"; what: "save" | "test" | "remove" }
  | { type: "saved"; result: VoiceChatSaveResult }
  | { type: "tested"; result: VoiceChatTestResult }
  | { type: "removed"; status: VoiceChatKeyStatus }
  | { type: "failed" };

export const initCard = (company: VoiceChatCompany = "openai"): CardState => ({ company, status: null, draft: "", reveal: false, busy: null, notice: null, badKey: false });

const FAILURE_TEXT = {
  "key-rejected": "vc.t.rejected",
  "no-credit": "vc.t.noCredit",
  "rate-limited": "vc.t.rateLimited",
  offline: "vc.t.offline",
  unavailable: "vc.t.unavailable",
  "no-key": "vc.t.noKey",
  "encryption-unavailable": "vc.noEncryption",
  "save-failed": "vc.saveFailed",
} as const;

function failed(s: CardState, code: keyof typeof FAILURE_TEXT): CardState {
  const badKey = code === "key-rejected";
  const text = badKey && s.company === "google" ? "vc.t.rejectedGoogle" : FAILURE_TEXT[code];
  return { ...s, busy: null, badKey, notice: { tone: "error", text: at(text, { company: COMPANY_NAMES[s.company] }) } };
}

function afterSave(s: CardState, result: VoiceChatSaveResult): CardState {
  // Main tested a Google key before it saved it.
  if (result.ok)
    return { ...s, status: { hasKey: true, canEncrypt: true }, draft: "", reveal: false, busy: null, notice: { tone: "ok", text: at(s.company === "google" ? "vc.works" : "vc.keySaved") } };
  const status = result.code === "encryption-unavailable" && s.status ? { ...s.status, canEncrypt: false } : s.status;
  return failed({ ...s, status }, result.code);
}

function afterTest(s: CardState, result: VoiceChatTestResult): CardState {
  return result.ok ? { ...s, busy: null, notice: { tone: "ok", text: at("vc.works") } } : failed(s, result.code);
}

function afterRemove(s: CardState, status: VoiceChatKeyStatus): CardState {
  return { ...s, busy: null, status, draft: "", reveal: false, notice: { tone: "info", text: at("vc.keyRemoved") } };
}

function afterInvalid(s: CardState): CardState {
  return { ...s, badKey: true, notice: { tone: "error", text: at(s.company === "google" ? "vc.invalidGoogle" : "vc.invalid") } };
}

/** Only a test says what it is doing; the other actions show it on their button. */
function whileBusy(s: CardState, what: CardState["busy"]): CardState {
  return { ...s, busy: what, badKey: false, notice: what === "test" ? { tone: "info", text: at("vc.checking", { company: COMPANY_NAMES[s.company] }) } : null };
}

export function cardReducer(s: CardState, a: CardAction): CardState {
  switch (a.type) {
    case "loaded":
      return { ...s, status: a.status };
    case "draft":
      return { ...s, draft: a.text, reveal: a.text ? s.reveal : false, notice: null, badKey: false };
    case "reveal":
      return { ...s, reveal: !s.reveal };
    case "invalid":
      return afterInvalid(s);
    case "busy":
      return whileBusy(s, a.what);
    case "saved":
      return s.busy === "save" ? afterSave(s, a.result) : s;
    case "tested":
      return s.busy === "test" ? afterTest(s, a.result) : s;
    case "removed":
      return s.busy === "remove" ? afterRemove(s, a.status) : s;
    case "failed":
      return { ...s, busy: null, notice: { tone: "error", text: at("vc.failed") } };
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
}
