// The voice chat and the online rewriter, which share the saved keys.
import { createRewriteProviders, type RewriteFailureReason } from "./dictation";
import type { createMicOwners } from "./mic-owners";
import type { keyStores } from "./voice-chat/key-store";
import { createVoiceChat } from "./voice-chat/service";

type VoiceDeps = Parameters<typeof createVoiceChat>[0];

/** The voice chat's name for the reason the online writer gave. */
function notesKeyError(code: RewriteFailureReason) {
  if (code === "refused") return "key-rejected";
  if (code === "no-credit" || code === "rate-limited") return code;
  return code === "unreachable" ? "offline" : "unavailable";
}
export function createVoiceParts(d: {
  stores: ReturnType<typeof keyStores>;
  config: VoiceDeps["config"];
  saveConfig: VoiceDeps["saveConfig"];
  log: VoiceDeps["log"];
  openaiBaseUrl: string | undefined;
  micOwners: ReturnType<typeof createMicOwners>;
}) {
  const { stores, config, saveConfig, log, openaiBaseUrl, micOwners } = d;
  // Removing a key from any dialog (voice chat's too) sets speech to text back to this computer, so a key saved later never turns it on by itself.
  for (const id of ["openai", "groq"] as const) {
    const keys = stores[id];
    const remove = keys.remove.bind(keys);
    keys.remove = async () => {
      await remove();
      if (config.dictation.speechWriter !== id) return;
      config.dictation.speechWriter = "local";
      saveConfig();
    };
  }
  const voiceChat = createVoiceChat({
    // Notes use the model the online rewriter would pick for OpenAI, with the voice chat's own key.
    writerModel: async (key, signal) => {
      const r = await rewriteProviders.writerModel("openai", key, signal);
      if (r.ok) return r;
      return { ok: false, code: notesKeyError(r.code) };
    },
    stores,
    config,
    saveConfig,
    log,
    baseUrl: openaiBaseUrl,
    // Dictation waits while a conversation in the browser holds the microphone.
    ...micOwners.voiceChat(),
  });
  const rewriteProviders = createRewriteProviders({
    stores,
    baseUrls: { openai: openaiBaseUrl && `${openaiBaseUrl}/v1` },
    warn: (title, detail) => log.warn(title, detail),
  });
  return { voiceChat, rewriteProviders };
}
