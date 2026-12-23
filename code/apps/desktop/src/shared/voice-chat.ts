import type { VoiceChatCompany, VoiceChatErrorCode } from "@speakkit/protocol";

/** An OpenAI secret key: `sk-` and URL-safe characters only (so no whitespace). Bounds are wide; the company decides what is valid. Google's docs give no pattern, so only its characters and length are checked. */
const API_KEY_SHAPE: Record<VoiceChatCompany, RegExp> = { openai: /^sk-[A-Za-z0-9_-]{17,396}$/, google: /^[A-Za-z0-9._-]{20,400}$/ };

/** The trimmed key when it has the shape of a key of that company, else null. */
export const normalizeApiKey = (raw: string, company: VoiceChatCompany = "openai"): string | null => {
  const key = raw.trim();
  return API_KEY_SHAPE[company].test(key) ? key : null;
};

/** What the renderer may know about the key: whether one is saved, never any part of it. */
export interface VoiceChatKeyStatus {
  hasKey: boolean;
  /** False when this computer cannot encrypt secrets; saving is then refused. */
  canEncrypt: boolean;
}

/** A Google key is tested before it is saved, so its save can also fail like a test. */
export type VoiceChatSaveResult = { ok: true } | { ok: false; code: "encryption-unavailable" | "save-failed" | VoiceChatErrorCode };
export type VoiceChatTestResult = { ok: true } | { ok: false; code: VoiceChatErrorCode };
