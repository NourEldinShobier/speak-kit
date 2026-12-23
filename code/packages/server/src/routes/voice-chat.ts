import type { ServerResponse } from "node:http";
import { parseVoiceChatConnect, parseVoiceChatMic, type VoiceChatConnectErrorCode, type VoiceChatConnected, type VoiceChatStatus } from "@speakkit/protocol";
import { HttpError, json, readBody } from "../http";
import type { Route } from "../router";
import type { MintLimiter } from "../voice-chat";

/** Room for the offer and the longest instructions. */
const CONNECT_MAX_BODY = 512 * 1024;
const STATUS: Record<VoiceChatConnectErrorCode, number> = { "no-key": 409, "provider-changed": 409, "key-rejected": 424, "no-credit": 402, "rate-limited": 429, offline: 503, unavailable: 502 };
const MESSAGE: Record<VoiceChatConnectErrorCode, string> = {
  "no-key": "no API key is saved in Speak Kit for the chosen provider",
  "provider-changed": "another voice chat provider is chosen in Speak Kit",
  "key-rejected": "the provider did not accept the saved key",
  "no-credit": "the provider account has no credit",
  "rate-limited": "too many requests",
  offline: "the provider could not be reached",
  unavailable: "voice chat is not available",
};

function fail(res: ServerResponse, code: VoiceChatConnectErrorCode, status = STATUS[code]): void {
  json(res, status, { code, error: { code, message: MESSAGE[code] } });
}

/** Counts the attempt; true when it was over the limit and has been answered. */
function overLimit(res: ServerResponse, limiter: MintLimiter): boolean {
  const wait = limiter.take();
  if (!wait) return false;
  res.setHeader("Retry-After", String(wait));
  fail(res, "rate-limited");
  return true;
}

const unavailable = () => ({ ok: false as const, code: "unavailable" as const });

/** Voice chat: whether a key is saved, short-lived Realtime client secrets minted with it, and sessions the app opens at the provider. The key never leaves the app. */
export const voiceChatRoutes: Route[] = [
  {
    method: "GET",
    path: "/v1/voice-chat/status",
    handle: async ({ res }, { voiceChat }) => {
      let hasKey = false;
      try {
        hasKey = (await voiceChat?.hasKey()) ?? false;
      } catch {
        hasKey = false; // an unreadable key store counts as no key
      }
      const status: VoiceChatStatus = { hasKey, ...(voiceChat && { provider: voiceChat.provider() }) };
      json(res, 200, status);
    },
  },
  {
    method: "POST",
    path: "/v1/voice-chat/session",
    handle: async ({ req, res, signal }, { voiceChat, mintLimiter }) => {
      req.resume();
      if (!voiceChat) return fail(res, "unavailable", 503);
      if (overLimit(res, mintLimiter)) return;
      const r = await voiceChat.mint(signal).catch(unavailable);
      if (signal.aborted) return; // the deadline answered 504 already
      if (!r.ok) return fail(res, r.code);
      const { clientSecret, expiresAt, model, voice } = r.session;
      json(res, 200, { clientSecret, expiresAt, model, voice });
    },
  },
  {
    method: "POST",
    path: "/v1/voice-chat/connect",
    handle: async ({ req, res, signal }, { voiceChat, mintLimiter }) => {
      const body = parseVoiceChatConnect(await readBody(req, CONNECT_MAX_BODY));
      if (!body) throw new HttpError(400, "invalid-request", "expected { provider, sdp, instructions, search }");
      if (!voiceChat) return fail(res, "unavailable", 503);
      if (voiceChat.provider() !== body.provider) return fail(res, "provider-changed");
      if (overLimit(res, mintLimiter)) return;
      const gone = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) gone.abort();
      });
      const stop = AbortSignal.any([signal, gone.signal]);
      const r = await voiceChat.connect(body, stop).catch(unavailable);
      if (stop.aborted) return; // the deadline answered 504 already, or nobody is waiting
      if (!r.ok) return fail(res, r.code);
      const answer: VoiceChatConnected = { provider: body.provider, sdp: r.sdp };
      json(res, 200, answer);
    },
  },
  {
    method: "POST",
    path: "/v1/voice-chat/mic",
    handle: async ({ req, res }, { voiceChat }) => {
      const body = parseVoiceChatMic(await readBody(req, 256));
      if (!body) throw new HttpError(400, "invalid-request", "expected { held }");
      voiceChat?.mic?.(body.held);
      res.statusCode = 204;
      res.end();
    },
  },
];
