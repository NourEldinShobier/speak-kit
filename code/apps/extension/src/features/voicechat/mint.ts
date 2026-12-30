import {
  DEFAULT_VOICE_CHAT_PROVIDER,
  parseVoiceChatConnectError,
  parseVoiceChatConnected,
  parseVoiceChatError,
  parseVoiceChatSession,
  parseVoiceChatStatus,
  type VoiceChatConnect,
  type VoiceChatProvider,
  type VoiceChatSession,
  type VoiceProblem,
} from "@speakkit/protocol";
import { ignore } from "../../shared/ignore";
import { tokenRejected } from "../../shared/rejection";

/** Calls to the Speak Kit app on 127.0.0.1. The app holds the provider keys; this side only ever sees a short-lived client secret, or just the answer of a connection the app opened. */
export interface LocalDeps {
  fetch: typeof fetch;
  port: number;
  token: string;
  /** per call; default 15 s */
  timeoutMs?: number;
}

export type Minted = { ok: true; session: VoiceChatSession } | { ok: false; problem: VoiceProblem };

const TIMEOUT_MS = 15_000;

export async function call(d: LocalDeps, path: string, init: RequestInit): Promise<Response | VoiceProblem> {
  if (!d.token) return "unpaired";
  const timeout = AbortSignal.timeout(d.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await d.fetch(`http://127.0.0.1:${d.port}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${d.token}` },
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
    return res;
  } catch {
    return "app-not-running";
  }
}

/** POST /v1/voice-chat/session: a fresh client secret. Errors come back as the problem to show, never as text from the response. */
export async function mintSession(d: LocalDeps): Promise<Minted> {
  const res = await call(d, "/v1/voice-chat/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (typeof res === "string") return { ok: false, problem: res };
  const body: unknown = await res.json().catch(ignore);
  const code = parseVoiceChatError(body);
  if (code) return { ok: false, problem: code }; // the app's own codes win over its HTTP status
  if (tokenRejected(res.status, body)) return { ok: false, problem: "unpaired" };
  if (res.ok) {
    const session = parseVoiceChatSession(body);
    return session ? { ok: true, session } : { ok: false, problem: "unavailable" };
  }
  return { ok: false, problem: "unavailable" };
}

/** POST /v1/voice-chat/connect: the app opens a session with its key and answers with the provider's SDP. Aborting `signal` drops the request, and the app then stops opening the session. */
export async function connectVoice(d: LocalDeps, req: VoiceChatConnect, signal: AbortSignal): Promise<{ ok: true; sdp: string } | { ok: false; problem: VoiceProblem }> {
  const res = await call(d, "/v1/voice-chat/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal });
  if (typeof res === "string") return { ok: false, problem: res };
  const body: unknown = await res.json().catch(ignore);
  const code = parseVoiceChatConnectError(body);
  if (code) return { ok: false, problem: code };
  if (tokenRejected(res.status, body)) return { ok: false, problem: "unpaired" };
  const answer = res.ok ? parseVoiceChatConnected(body) : undefined;
  return answer?.provider === req.provider ? { ok: true, sdp: answer.sdp } : { ok: false, problem: "unavailable" };
}

/** GET /v1/voice-chat/status: the chosen provider and whether the app has a key for it. An app from before the choice means OpenAI's Realtime model. */
export async function voiceStatus(d: LocalDeps): Promise<{ ok: true; hasKey: boolean; provider: VoiceChatProvider } | { ok: false; problem: VoiceProblem }> {
  const res = await call(d, "/v1/voice-chat/status", {});
  if (typeof res === "string") return { ok: false, problem: res };
  const body: unknown = await res.json().catch(ignore);
  if (tokenRejected(res.status, body)) return { ok: false, problem: "unpaired" };
  const status = res.ok ? parseVoiceChatStatus(body) : undefined;
  return status ? { ok: true, hasKey: status.hasKey, provider: status.provider ?? DEFAULT_VOICE_CHAT_PROVIDER } : { ok: false, problem: "unavailable" };
}
