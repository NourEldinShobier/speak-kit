/** List prices in dollars per million tokens. The meter is an estimate: the account's own price list wins. developers.openai.com/api/docs/pricing.md, read 2026-12-23. */
export const REALTIME_PRICES = {
  "openai-realtime": { audioIn: 32, audioOut: 64, textIn: 4, textOut: 24, cachedText: 0.4, cachedAudio: 0.4 },
  "openai-realtime-mini": { audioIn: 10, audioOut: 20, textIn: 0.6, textOut: 2.4, cachedText: 0.06, cachedAudio: 0.3 },
} as const;
export type RealtimePrice = Record<keyof (typeof REALTIME_PRICES)["openai-realtime"], number>;

/** The `usage` of a response.done event (only the fields the meter reads). */
export interface RealtimeUsage {
  input_tokens?: number;
  output_tokens?: number;
  input_token_details?: {
    text_tokens?: number;
    audio_tokens?: number;
    cached_tokens?: number;
    cached_tokens_details?: { text_tokens?: number; audio_tokens?: number };
  };
  output_token_details?: { text_tokens?: number; audio_tokens?: number };
}

const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

/** Cost of one response in dollars. Cached tokens are billed at the cached price instead of their modality's. */
export function responseCost(u: RealtimeUsage, price: RealtimePrice): number {
  const i = u.input_token_details;
  const textIn = n(i?.text_tokens);
  const audioIn = n(i?.audio_tokens);
  const cached = n(i?.cached_tokens);
  const split = i?.cached_tokens_details;
  // without a split the cache is assumed to be text: it is the instructions, the start of every prompt
  const cachedText = Math.min(textIn, split ? n(split.text_tokens) : cached);
  const cachedAudio = Math.min(audioIn, split ? n(split.audio_tokens) : Math.max(0, cached - cachedText));
  const o = u.output_token_details;
  const micros =
    (textIn - cachedText) * price.textIn +
    (audioIn - cachedAudio) * price.audioIn +
    cachedText * price.cachedText +
    cachedAudio * price.cachedAudio +
    n(o?.text_tokens) * price.textOut +
    n(o?.audio_tokens) * price.audioOut;
  return micros / 1e6;
}

/** gemini-live-1, paid tier, dollars per million tokens. The output price of text covers thinking. ai.google.dev/gemini-api/docs/pricing, read 2026-12-23. */
const GEMINI = { in: { text: 0.75, audio: 3 }, cached: { text: 0.0375, audio: 0.15 }, out: { text: 4.5, audio: 12 } } as const;

type ByModality = { modality?: string; tokens?: number }[];
/** The fields of a usage_update the meter reads. */
export interface GeminiUsage {
  input_tokens_by_modality?: ByModality;
  cached_tokens_by_modality?: ByModality;
  output_tokens_by_modality?: ByModality;
  total_input_tokens?: number;
  total_cached_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  total_tool_use_tokens?: number;
}

/** Text tokens and all others; without a split, and for a modality the price list does not name, the higher audio price counts. */
const split = (list: ByModality | undefined, total: unknown) => {
  if (!Array.isArray(list) || !list.length) return { text: 0, audio: n(total) };
  const text = list.filter((x) => x.modality?.toLowerCase() === "text").reduce((a, x) => a + n(x.tokens), 0);
  return { text, audio: list.reduce((a, x) => a + n(x.tokens), 0) - text };
};

/** Cost of one usage_update in dollars. Google does not say whether the output total holds the thinking tokens, so they are added: the estimate errs high. */
export function geminiCost(u: GeminiUsage): number {
  const input = split(u.input_tokens_by_modality, u.total_input_tokens);
  const cached = split(u.cached_tokens_by_modality, u.total_cached_tokens);
  const out = split(u.output_tokens_by_modality, u.total_output_tokens);
  let micros = n(u.total_thought_tokens) * GEMINI.out.text + n(u.total_tool_use_tokens) * GEMINI.in.text;
  for (const m of ["text", "audio"] as const) micros += Math.max(0, input[m] - cached[m]) * GEMINI.in[m] + cached[m] * GEMINI.cached[m] + out[m] * GEMINI.out[m];
  return micros / 1e6;
}

/** gpt-live-1.2 bills active time, silence and mute included, and at least 15 seconds for a session. developers.openai.com/api/docs/guides/voice-latency-cost.md?api=live, read 2026-12-23. */
const LIVE_USD_PER_MINUTE = 0.05;
const LIVE_MIN_SECONDS = 15;
export const liveCost = (seconds: number) => (Math.max(LIVE_MIN_SECONDS, seconds) * LIVE_USD_PER_MINUTE) / 60;

/** The usage of a Responses API answer: what the backend model of GPT-Live spent on a search. */
export interface ResponsesUsage {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number };
}
/** gpt-6-luna, dollars per million tokens, from the same price list as the Realtime models. */
const LUNA = { in: 0.1, cached: 0.01, out: 0.5 } as const;
/** Counted for a backend answer that reports no usage. */
export const LIVE_BACKEND_UNKNOWN_USD = 0.001;
export function liveBackendCost(u: ResponsesUsage): number {
  const cached = Math.min(n(u.input_tokens), n(u.input_tokens_details?.cached_tokens));
  return ((n(u.input_tokens) - cached) * LUNA.in + cached * LUNA.cached + n(u.output_tokens) * LUNA.out) / 1e6;
}
