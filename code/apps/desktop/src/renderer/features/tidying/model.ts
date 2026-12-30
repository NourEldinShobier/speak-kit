/** The state logic of the "Tidy my text with" row and its dialogs, apart from React so it can run against a fake bridge. */
import type { DictationBridge, RewriteProviderList } from "../../../shared/dictation/contract";
import type { RewriteProviderId, RewriteWriter } from "../../../shared/dictation/settings";

export type Bridge = Pick<DictationBridge, "rewriteProviders" | "rewriteTestKey" | "rewriteSaveKey" | "rewriteRemoveKey" | "rewriteSetWriter" | "rewriteTry">;

export type Check = "idle" | "checking" | "works" | "refused" | "unreachable" | "no-model" | "save-failed" | "encryption-unavailable" | "failed";

export const SERVICE_NAMES: Record<RewriteProviderId, string> = { openai: "OpenAI", groq: "Groq" };

/** What the row shows: the writer in use, and whether an online one cannot be reached because there is no network. */
export const rowView = (writer: RewriteWriter, online: boolean): { service?: string; offline: boolean } =>
  writer === "local" ? { offline: false } : { service: SERVICE_NAMES[writer], offline: !online };

/** The service tile the dialog opens on: the one in use, else one with a saved key, else the first. */
export const startService = (list: RewriteProviderList): RewriteProviderId => (list.writer !== "local" ? list.writer : (list.providers.find((p) => p.hasKey)?.id ?? "openai"));

export const hasKey = (list: RewriteProviderList, id: RewriteProviderId): boolean => list.providers.some((p) => p.id === id && p.hasKey);

/** The entry field shows for a service without a key, and for a saved key the service no longer accepts. */
export const needsKey = (saved: boolean, refused: boolean): boolean => !saved || refused;

/** Checks the typed key, or the saved one when none is given. */
export async function checkKey(bridge: Bridge, id: RewriteProviderId, key?: string): Promise<Check> {
  try {
    const r = await bridge.rewriteTestKey(id, key);
    if (r.ok) return "works";
    return r.code === "no-key" ? "refused" : r.code;
  } catch {
    return "failed";
  }
}

/** Saves the typed key (when there is one) and hands the writing to the service. Nothing changes writer unless both work. */
export async function turnOn(bridge: Bridge, id: RewriteProviderId, key?: string): Promise<Check> {
  try {
    if (key !== undefined) {
      const saved = await bridge.rewriteSaveKey(id, key);
      if (!saved.ok) return saved.code === "no-key" ? "refused" : saved.code;
    }
    const set = await bridge.rewriteSetWriter(id);
    if (set.ok) return "works";
    return set.code === "no-key" ? "refused" : set.code;
  } catch {
    return "failed";
  }
}

/** Saves the typed key (when there is one) and has the service turn speech into text. Tidying is left as it is. */
export async function turnOnSpeech(
  bridge: Pick<Bridge, "rewriteSaveKey"> & { speechSetWriter(id: RewriteProviderId): Promise<{ ok: true } | { ok: false; code: "no-key" | "encryption-unavailable" }> },
  id: RewriteProviderId,
  key?: string,
): Promise<Check> {
  try {
    if (key !== undefined) {
      const saved = await bridge.rewriteSaveKey(id, key);
      if (!saved.ok) return saved.code === "no-key" ? "refused" : saved.code;
    }
    const set = await bridge.speechSetWriter(id);
    if (set.ok) return "works";
    return set.code === "no-key" ? "refused" : set.code;
  } catch {
    return "failed";
  }
}
