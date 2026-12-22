import { VOICE_CHAT_MODEL, type VoiceChatErrorCode, type VoiceChatVoice } from "@speakkit/protocol";
import type { VoiceChatService } from "@speakkit/server";
import type { Config } from "../../shared/schemas";
import { normalizeApiKey, type VoiceChatKeyStatus, type VoiceChatSaveResult, type VoiceChatTestResult } from "../../shared/voice-chat";
import type { Logger } from "../context";
import type { KeyStore } from "./key-store";
import { completeJson, mintClientSecret, OPENAI_BASE_URL, testKey, type OpenAiResult } from "./openai";

/** The model that writes transcript notes and the request fields it needs, or why none could be chosen. */
export type WriterModel = (key: string, signal: AbortSignal) => Promise<{ ok: true; model: string; params: Record<string, unknown> } | { ok: false; code: VoiceChatErrorCode }>;

interface Deps {
  store: KeyStore;
  config: Config;
  saveConfig(): void;
  log: Logger;
  /** The same choice the online rewriter makes, so a retired model is changed in one place. */
  writerModel: WriterModel;
  /** Tests point this at a fake OpenAI; the app uses OpenAI itself. */
  baseUrl?: string | undefined;
  fetch?: typeof fetch;
  /** The conversation in the browser holds the microphone or lets it go. */
  mic?: VoiceChatService["mic"];
}

/** The part the local server calls: the key check and the minting. */
function serverOf(d: Deps, net: () => { baseUrl: string; fetch: typeof fetch }): VoiceChatService {
  const { store, config, log } = d;
  return {
    hasKey: () => store.has(),
    mint: async (signal) => {
      const key = await store.read();
      if (!key) return { ok: false, code: "no-key" };
      const voice = config.voiceChatVoice;
      const r = await mintClientSecret(key, { ...net(), signal, model: VOICE_CHAT_MODEL, voice });
      if (!r.ok) {
        log.warn("voice chat: client secret refused", r.code);
        return r;
      }
      return { ok: true, session: { ...r.value, model: VOICE_CHAT_MODEL, voice } };
    },
    ...(d.mic && { mic: d.mic }),
  };
}

/** The voice chat of the app: the saved key, its test, the voice, and the minting the local server calls. The key goes only to OpenAI. */
export function createVoiceChat(d: Deps) {
  const { store, config, log } = d;
  const net = () => ({ baseUrl: d.baseUrl ?? OPENAI_BASE_URL, fetch: d.fetch ?? fetch });

  const status = async (): Promise<VoiceChatKeyStatus> => ({ hasKey: await store.has(), canEncrypt: store.canEncrypt() });

  const server = serverOf(d, net);

  return {
    server,
    status,
    async setKey(raw: string): Promise<VoiceChatSaveResult> {
      const key = normalizeApiKey(raw);
      if (!key) return { ok: false, code: "save-failed" };
      try {
        return (await store.save(key)) ? { ok: true } : { ok: false, code: "encryption-unavailable" };
      } catch (e) {
        log.error("voice chat: key could not be saved", (e as NodeJS.ErrnoException).code ?? "unknown");
        return { ok: false, code: "save-failed" };
      }
    },
    async removeKey(): Promise<VoiceChatKeyStatus> {
      await store.remove();
      return status();
    },
    async testKey(): Promise<VoiceChatTestResult> {
      const key = await store.read();
      if (!key) return { ok: false, code: "no-key" };
      const r = await testKey(key, net());
      return r.ok ? { ok: true } : r;
    },
    /** One JSON answer from the writer model, for the transcript notes. No saved key is "no-key"; the key goes only to OpenAI. */
    async complete(system: string, user: string, signal: AbortSignal): Promise<OpenAiResult<string>> {
      const key = await store.read();
      if (!key) return { ok: false, code: "no-key" };
      const picked = await d.writerModel(key, signal);
      if (!picked.ok) return picked;
      return completeJson(key, { ...net(), signal, model: picked.model, params: picked.params, system, user });
    },
    setVoice(voice: VoiceChatVoice): void {
      config.voiceChatVoice = voice;
      d.saveConfig();
    },
  };
}
export type VoiceChat = ReturnType<typeof createVoiceChat>;
