import { VOICE_CHAT_PROVIDER_INFO, type VoiceChatCompany, type VoiceChatConnect, type VoiceChatErrorCode, type VoiceChatProvider, type VoiceChatVoice } from "@speakkit/protocol";
import type { VoiceChatService } from "@speakkit/server";
import type { Config } from "../../shared/schemas";
import { normalizeApiKey, type VoiceChatKeyStatus, type VoiceChatSaveResult, type VoiceChatTestResult } from "../../shared/voice-chat";
import type { Logger } from "../context";
import type { KeyStore } from "./key-store";
import * as gemini from "./gemini";
import * as live from "./openai-live";
import { completeJson, mintClientSecret, OPENAI_BASE_URL, testKey, type OpenAiResult } from "./openai";

/** The model that writes transcript notes and the request fields it needs, or why none could be chosen. */
export type WriterModel = (key: string, signal: AbortSignal) => Promise<{ ok: true; model: string; params: Record<string, unknown> } | { ok: false; code: VoiceChatErrorCode }>;

interface Deps {
  stores: Record<VoiceChatCompany, KeyStore>;
  config: Config;
  saveConfig(): void;
  log: Logger;
  /** The same choice the online rewriter makes, so a retired model is changed in one place. */
  writerModel: WriterModel;
  /** Tests point this at a fake OpenAI; the app uses OpenAI itself. */
  baseUrl?: string | undefined;
  googleBaseUrl?: string | undefined;
  fetch?: typeof fetch;
  /** The conversation in the browser holds the microphone or lets it go. */
  mic?: VoiceChatService["mic"];
}

type Net = (company?: VoiceChatCompany) => { baseUrl: string; fetch: typeof fetch };

/** Opens the session at the one provider the request names, with that company's key. */
function openSession(d: Deps, { provider, ...req }: VoiceChatConnect, o: { net: Net; key: string; signal: AbortSignal }): Promise<OpenAiResult<string>> {
  switch (provider) {
    case "gemini-live":
      return gemini.connect(o.key, req, { ...o.net("google"), signal: o.signal });
    case "openai-live":
      return live.connect(o.key, req, { ...o.net(), signal: o.signal, voice: d.config.voiceChatVoice });
  }
}

/** The part the local server calls: the key check, the minting and the opening of sessions. */
function serverOf(d: Deps, net: Net): VoiceChatService {
  const { stores, config, log } = d;
  const provider = () => config.voiceChatProvider;
  const companyOf = (p: VoiceChatProvider) => VOICE_CHAT_PROVIDER_INFO[p].company;
  return {
    provider,
    hasKey: () => stores[companyOf(provider())].has(),
    mint: async (signal) => {
      const chosen = provider();
      if (chosen !== "openai-realtime" && chosen !== "openai-realtime-mini") return { ok: false, code: "unavailable" };
      const { model } = VOICE_CHAT_PROVIDER_INFO[chosen];
      const key = await stores.openai.read();
      if (!key) return { ok: false, code: "no-key" };
      const voice = config.voiceChatVoice;
      const r = await mintClientSecret(key, { ...net(), signal, model, voice });
      if (!r.ok) {
        log.warn("voice chat: client secret refused", r.code);
        return r;
      }
      return { ok: true, session: { ...r.value, model, voice } };
    },
    connect: async (req, signal) => {
      const key = await stores[companyOf(req.provider)].read();
      if (provider() !== req.provider) return { ok: false, code: "provider-changed" };
      if (!key) return { ok: false, code: "no-key" };
      const r = await openSession(d, req, { net, key, signal });
      if (!r.ok) {
        log.warn("voice chat: session refused", r.code);
        return r;
      }
      return { ok: true, sdp: r.value };
    },
    ...(d.mic && { mic: d.mic }),
  };
}

const netOf =
  (d: Deps): Net =>
  (company = "openai") => ({ baseUrl: company === "google" ? (d.googleBaseUrl ?? gemini.GOOGLE_BASE_URL) : (d.baseUrl ?? OPENAI_BASE_URL), fetch: d.fetch ?? fetch });

/** Each company tests its own keys. */
const checkKey = (net: Net, company: VoiceChatCompany, key: string) => (company === "google" ? gemini.testKey : testKey)(key, net(company));

/** The voice chat of the app: the saved keys, their test, the voice and provider, and what the local server calls. A key goes only to its own company. */
export function createVoiceChat(d: Deps) {
  const { stores, config, log } = d;
  const net = netOf(d);

  const status = async (company: VoiceChatCompany = "openai"): Promise<VoiceChatKeyStatus> => ({ hasKey: await stores[company].has(), canEncrypt: stores[company].canEncrypt() });
  const server = serverOf(d, net);

  return {
    server,
    status,
    /** Encrypts and saves the key. A Google key is tested first, and one that does not work is not saved. */
    async setKey(raw: string, company: VoiceChatCompany = "openai"): Promise<VoiceChatSaveResult> {
      const key = normalizeApiKey(raw, company);
      if (!key) return { ok: false, code: "save-failed" };
      if (company === "google") {
        if (!stores.google.canEncrypt()) return { ok: false, code: "encryption-unavailable" };
        const r = await checkKey(net, company, key);
        if (!r.ok) return r;
      }
      try {
        return (await stores[company].save(key)) ? { ok: true } : { ok: false, code: "encryption-unavailable" };
      } catch (e) {
        log.error("voice chat: key could not be saved", (e as NodeJS.ErrnoException).code ?? "unknown");
        return { ok: false, code: "save-failed" };
      }
    },
    async removeKey(company: VoiceChatCompany = "openai"): Promise<VoiceChatKeyStatus> {
      await stores[company].remove();
      return status(company);
    },
    async testKey(company: VoiceChatCompany = "openai"): Promise<VoiceChatTestResult> {
      const key = await stores[company].read();
      if (!key) return { ok: false, code: "no-key" };
      const r = await checkKey(net, company, key);
      return r.ok ? { ok: true } : r;
    },
    /** One JSON answer from the writer model, for the transcript notes. No saved key is "no-key"; the key goes only to OpenAI. */
    async complete(system: string, user: string, signal: AbortSignal): Promise<OpenAiResult<string>> {
      const key = await stores.openai.read();
      if (!key) return { ok: false, code: "no-key" };
      const picked = await d.writerModel(key, signal);
      if (!picked.ok) return picked;
      return completeJson(key, { ...net(), signal, model: picked.model, params: picked.params, system, user });
    },
    setVoice(voice: VoiceChatVoice): void {
      config.voiceChatVoice = voice;
      d.saveConfig();
    },
    setProvider(provider: VoiceChatProvider): void {
      config.voiceChatProvider = provider;
      d.saveConfig();
    },
  };
}
export type VoiceChat = ReturnType<typeof createVoiceChat>;
