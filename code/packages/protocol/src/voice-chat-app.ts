import * as v from "valibot";

/**
 * Voice chat key handling: the long-lived API keys (OpenAI, Google) stay in the desktop app; the extension only gets short-lived Realtime client secrets, or for the
 * other models just the SDP answer of a connection the app opened.
 *
 *   GET  /v1/voice-chat/status   -> 200 VoiceChatStatus
 *   POST /v1/voice-chat/session  -> 200 VoiceChatSession | VoiceChatError (no request body; only while a Realtime model is chosen, else "unavailable")
 *   POST /v1/voice-chat/connect  -> 200 VoiceChatConnected | an error body, body VoiceChatConnect; refused with "provider-changed" when `provider` is not the chosen one
 *   POST /v1/voice-chat/mic      -> 204, body { held }: the conversation holds the microphone (true, repeated every few seconds) or let it go (false)
 *
 * session and connect share one limit: at most 10 per minute, then 429 "rate-limited".
 * Error HTTP status per code: no-key 409, provider-changed 409, key-rejected 424, no-credit 402, rate-limited 429, offline 503, unavailable 502 (503 when the app has no voice chat service).
 */
export const VOICE_CHAT_MODEL = "gpt-realtime-2.1";
/** Selectable voice chat models; the first is the default. The mini model is cheaper and a little less capable. */
export const VOICE_CHAT_MODELS = [VOICE_CHAT_MODEL, "gpt-realtime-2.1-mini"] as const;
export type VoiceChatModel = (typeof VOICE_CHAT_MODELS)[number];
/** Built-in voices of the Realtime API (GA). */
export const VOICE_CHAT_VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"] as const;
export type VoiceChatVoice = (typeof VOICE_CHAT_VOICES)[number];
export const DEFAULT_VOICE_CHAT_VOICE: VoiceChatVoice = "marin";

/** Token saving defaults of every voice session: short answers, and the oldest turns dropped (20 percent at a time, so the cached prefix survives between drops) once the turns after the instructions pass the limit. */
export const VOICE_CHAT_LIMITS = {
  maxOutputTokens: 400,
  retentionRatio: 0.8,
  postInstructionTokens: 6000,
} as const;

/** The session fields of those limits, as the Realtime API names them (a client secret and a session.update take the same). */
export const voiceChatSessionLimits = () => ({
  max_output_tokens: VOICE_CHAT_LIMITS.maxOutputTokens,
  truncation: { type: "retention_ratio", retention_ratio: VOICE_CHAT_LIMITS.retentionRatio, token_limits: { post_instructions: VOICE_CHAT_LIMITS.postInstructionTokens } },
});

export const VOICE_CHAT_ERROR_CODES = ["no-key", "key-rejected", "no-credit", "rate-limited", "offline", "unavailable"] as const;
export type VoiceChatErrorCode = (typeof VOICE_CHAT_ERROR_CODES)[number];

/** The choices of voice chat; the first is the default. The two Realtime ones connect with a client secret, the others through POST /v1/voice-chat/connect. */
export const VOICE_CHAT_PROVIDERS = ["openai-realtime", "openai-realtime-mini", "openai-live", "gemini-live"] as const;
export type VoiceChatProvider = (typeof VOICE_CHAT_PROVIDERS)[number];
export const DEFAULT_VOICE_CHAT_PROVIDER: VoiceChatProvider = "openai-realtime";
/** The companies that get the voice and the page text: one key and one consent for each. */
export const VOICE_CHAT_COMPANIES = ["openai", "google"] as const;
export type VoiceChatCompany = (typeof VOICE_CHAT_COMPANIES)[number];
export const VOICE_CHAT_PROVIDER_INFO = {
  "openai-realtime": { company: "openai", companyName: "OpenAI", name: "GPT Realtime 2.1", model: VOICE_CHAT_MODEL },
  "openai-realtime-mini": { company: "openai", companyName: "OpenAI", name: "GPT Realtime 2.1 mini", model: "gpt-realtime-2.1-mini" },
  "openai-live": { company: "openai", companyName: "OpenAI", name: "GPT-Live 1.2", model: "gpt-live-1.2" },
  "gemini-live": { company: "google", companyName: "Google", name: "Gemini Live 1", model: "gemini-live-1" },
} as const satisfies Record<VoiceChatProvider, { company: VoiceChatCompany; companyName: string; name: string; model: string }>;

/** `provider-changed`: the app is set to another provider than the one the person agreed to, so nothing was sent. */
export const VOICE_CHAT_CONNECT_ERROR_CODES = [...VOICE_CHAT_ERROR_CODES, "provider-changed"] as const;
export type VoiceChatConnectErrorCode = (typeof VOICE_CHAT_CONNECT_ERROR_CODES)[number];

const CONNECT_PROVIDERS = ["openai-live", "gemini-live"] as const satisfies readonly VoiceChatProvider[];

export interface VoiceChatConnect {
  provider: (typeof CONNECT_PROVIDERS)[number];
  /** The WebRTC offer of the extension. */
  sdp: string;
  /** The system instructions with the page text or its outline. */
  instructions: string;
  /** The page is only outlined, so the model gets the page search tool. */
  search: boolean;
}

export interface VoiceChatConnected {
  provider: VoiceChatConnect["provider"];
  /** The provider's WebRTC answer. */
  sdp: string;
}

/** The one tool a voice model gets; the extension answers it from the page index. */
export const VOICE_SEARCH_TOOL = {
  type: "function",
  name: "search_page",
  description:
    "Looks up the page text. The page is too long to include, so call this with a few keywords from the user's question, in the language of the page, before answering about its details. It returns the best matching passages.",
  parameters: { type: "object", properties: { query: { type: "string", description: "keywords to look for" } }, required: ["query"] },
} as const;

export interface VoiceChatStatus {
  /** A key is saved for the chosen provider. */
  hasKey: boolean;
  /** The chosen provider. Missing: an older app, which means openai-realtime. */
  provider?: VoiceChatProvider | undefined;
}

export interface VoiceChatSession {
  /** Ephemeral Realtime client secret ("ek_..."). Not the API key. */
  clientSecret: string;
  /** Unix seconds. */
  expiresAt: number;
  model: VoiceChatModel;
  voice: VoiceChatVoice;
}

/** `code` is repeated inside `error` so the generic `{ error: { code, message } }` parser also reads it. */
export interface VoiceChatError {
  code: VoiceChatErrorCode;
  error: { code: VoiceChatErrorCode; message: string };
}

const errorCode = v.picklist(VOICE_CHAT_ERROR_CODES);

export const voiceChatStatusSchema: v.GenericSchema<unknown, VoiceChatStatus> = v.object({
  hasKey: v.boolean(),
  // An unknown name makes the whole answer invalid: an older extension must not take a newer choice for OpenAI.
  provider: v.optional(v.picklist(VOICE_CHAT_PROVIDERS)),
});

export const voiceChatSessionSchema: v.GenericSchema<unknown, VoiceChatSession> = v.object({
  clientSecret: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.number(),
  model: v.picklist(VOICE_CHAT_MODELS),
  voice: v.picklist(VOICE_CHAT_VOICES),
});

export const voiceChatErrorSchema: v.GenericSchema<unknown, VoiceChatError> = v.object({
  code: errorCode,
  error: v.object({ code: errorCode, message: v.string() }),
});

const parser =
  <T>(schema: v.GenericSchema<unknown, T>) =>
  (x: unknown): T | undefined => {
    const r = v.safeParse(schema, x);
    return r.success ? r.output : undefined;
  };
/** Seconds between two "held" reports of a conversation; the app lets the claim lapse after three missed ones. */
export const VOICE_MIC_BEAT_MS = 10_000;
/** The parsed body of POST /v1/voice-chat/mic, or undefined when it does not match. */
export const parseVoiceChatMic = parser(v.strictObject({ held: v.boolean() }));
/** Returns the parsed answer of GET /v1/voice-chat/status, or undefined when it does not match. */
export const parseVoiceChatStatus = parser(voiceChatStatusSchema);
/** Returns the parsed answer of POST /v1/voice-chat/session, or undefined when it does not match. */
export const parseVoiceChatSession = parser(voiceChatSessionSchema);
/** Returns the code of an error body on any HTTP status: `{ code }` alone or the full VoiceChatError. Anything else is undefined. */
export const parseVoiceChatError = parser(
  v.pipe(
    v.object({ code: errorCode }),
    v.transform((b) => b.code),
  ),
);

const sdp = v.pipe(v.string(), v.minLength(1), v.maxLength(65_536));
/** The parsed body of POST /v1/voice-chat/connect, or undefined when it does not match. */
export const parseVoiceChatConnect = parser<VoiceChatConnect>(
  v.strictObject({ provider: v.picklist(CONNECT_PROVIDERS), sdp, instructions: v.pipe(v.string(), v.minLength(1), v.maxLength(204_800)), search: v.boolean() }),
);
/** Returns the parsed answer of POST /v1/voice-chat/connect, or undefined when it does not match. */
export const parseVoiceChatConnected = parser<VoiceChatConnected>(v.object({ provider: v.picklist(CONNECT_PROVIDERS), sdp }));
/** Like parseVoiceChatError, for an error body of POST /v1/voice-chat/connect. */
export const parseVoiceChatConnectError = parser<VoiceChatConnectErrorCode>(
  v.pipe(
    v.object({ code: v.picklist(VOICE_CHAT_CONNECT_ERROR_CODES) }),
    v.transform((b) => b.code),
  ),
);
