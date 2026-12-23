import * as v from "valibot";
import { VOICE_CHAT_PROVIDER_INFO, VOICE_SEARCH_TOOL, type VoiceChatConnect } from "@speakkit/protocol";
import { mapFailure, requestJson, type OpenAiOptions, type OpenAiResult } from "./openai";

export const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com";
const MODEL = VOICE_CHAT_PROVIDER_INFO["gemini-live"].model;
/** For all calls of one connection together; the local server gives up after 8 seconds. */
const CONNECT_MS = 7000;
const DISCARD_MS = 3000;

/** GET /v1beta/models/gemini-live-1: free, and needs a valid key. It cannot tell a free key from a paid one. */
export async function testKey(key: string, o: OpenAiOptions): Promise<OpenAiResult<true>> {
  const r = await requestJson({ ...o, path: `/v1beta/models/${MODEL}`, init: { method: "GET", headers: { "x-goog-api-key": key } }, defaultTimeoutMs: 5000 });
  if ("offline" in r) return { ok: false, code: "offline" };
  if (r.ok) return { ok: true, value: true };
  return { ok: false, code: r.status === 400 ? "key-rejected" : mapFailure(r.status, r.body) }; // Google answers 400 for a key it does not know
}

const text = v.pipe(v.string(), v.minLength(1));
const createdSchema = v.object({ id: text });
const tokenSchema = v.object({ auth_token: text });
const answerSchema = v.object({ answer_sdp: text });

/**
 * Opens a Gemini Live session with the offer and returns the answer: create the interaction, mint its token, exchange the SDP. The page documents the
 * exchange with the token of the interaction only, so that is what is sent; the token stays in the app. Nothing is retried.
 * https://aistudio.google.com/docs/live-api/live-interactions.md, read in December 2026.
 *
 * An interaction that nobody can join is deleted. Known limit: when the create call itself is cut off, its id never arrives and nothing can be deleted;
 * Google drops such a session from memory by itself.
 */
export async function connect(key: string, req: Omit<VoiceChatConnect, "provider">, o: OpenAiOptions): Promise<OpenAiResult<string>> {
  const deadline = AbortSignal.timeout(o.timeoutMs ?? CONNECT_MS);
  const signal = o.signal ? AbortSignal.any([o.signal, deadline]) : deadline;
  const post = async <T>(path: string, { body, headers }: { body: unknown; headers?: Record<string, string> }, schema: v.GenericSchema<unknown, T>): Promise<OpenAiResult<T>> => {
    const init = { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
    const r = await requestJson({ ...o, signal, path: `/v1beta/interactions${path}`, init, defaultTimeoutMs: CONNECT_MS });
    if ("offline" in r) return { ok: false, code: "offline" };
    if (!r.ok) return { ok: false, code: mapFailure(r.status, r.body) };
    const parsed = v.safeParse(schema, r.body);
    return parsed.success ? { ok: true, value: parsed.output } : { ok: false, code: "unavailable" };
  };
  const auth = { "x-goog-api-key": key };

  const session = {
    model: MODEL,
    store: false, // required for live sessions
    system_instruction: req.instructions,
    ...(req.search && { tools: [VOICE_SEARCH_TOOL], generation_config: { thinking_level: "low" } }),
  };
  const created = await post("", { body: session, headers: auth }, createdSchema);
  if (!created.ok) return created;
  const at = `/${encodeURIComponent(created.value.id)}`;
  const discard = <T>(failed: T): T => {
    // One try, not awaited, with its own time: the request it belongs to may be aborted already. DELETE is documented for interactions in general
    // (ai.google.dev/api/interactions-api); the live page does not name it, so whether it ends a live one is unproven.
    void requestJson({ baseUrl: o.baseUrl, fetch: o.fetch, path: `/v1beta/interactions${at}`, init: { method: "DELETE", headers: auth }, defaultTimeoutMs: DISCARD_MS });
    return failed;
  };
  const minted = await post(`${at}/auth_tokens`, { body: {}, headers: auth }, tokenSchema);
  if (!minted.ok) return discard(minted);
  const answer = await post(`${at}:webrtc?auth_token=${encodeURIComponent(minted.value.auth_token)}`, { body: { offer_sdp: req.sdp } }, answerSchema);
  if (answer.ok) return { ok: true, value: answer.value.answer_sdp };
  // The key worked for the two calls before, so a refusal here is about the token, not about the key.
  return discard(answer.code === "key-rejected" ? { ok: false, code: "unavailable" } : answer);
}
