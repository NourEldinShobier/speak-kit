import type { VoiceChatCompany } from "@speakkit/protocol";

/**
 * Whether the user agreed to the first-use card of voice chat (what is sent, and to which company): one agreement for each company, so choosing a model of
 * another one asks again. Kept in this browser only; the options page can take it back. The OpenAI key has no suffix: it is from before there was a choice.
 */
const KEYS: Record<VoiceChatCompany, string> = { openai: "speakkit.voiceConsent", google: "speakkit.voiceConsent.google" };
const COMPANIES = Object.keys(KEYS) as VoiceChatCompany[];

/** The companies the user agreed to. */
export async function voiceConsents(): Promise<VoiceChatCompany[]> {
  const got = await chrome.storage.local.get(Object.values(KEYS));
  return COMPANIES.filter((c) => !!got[KEYS[c]]);
}
export const giveVoiceConsent = (company: VoiceChatCompany) => chrome.storage.local.set({ [KEYS[company]]: true });
/** Takes every agreement back. */
export const forgetVoiceConsent = () => chrome.storage.local.remove(Object.values(KEYS));

/** Calls `cb` with the companies when a consent is given or forgotten; returns unsubscribe. */
export function onVoiceConsent(cb: (given: VoiceChatCompany[]) => void): () => void {
  const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && Object.values(KEYS).some((k) => k in changes)) void voiceConsents().then(cb, () => {});
  };
  chrome.storage.onChanged.addListener(on);
  return () => chrome.storage.onChanged.removeListener(on);
}
