import { describe, expect, it } from "vite-plus/test";
import { connectVoice, mintSession, voiceStatus } from "./mint";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const deps = (res: Response | Error, seen: { url?: string; auth?: string } = {}) => ({
  port: 47615,
  token: "tok-1",
  fetch: (async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.auth = (init.headers as Record<string, string>).Authorization!;
    if (res instanceof Error) throw res;
    return res;
  }) as unknown as typeof fetch,
});
const session = { clientSecret: "ek_abc", expiresAt: 1_900_000_000, model: "gpt-realtime-2.1", voice: "marin" };

describe("mintSession", () => {
  it("posts to the app with the pairing token and returns the session", async () => {
    const seen: { url?: string; auth?: string } = {};
    expect(await mintSession(deps(json(200, session), seen))).toEqual({ ok: true, session });
    expect(seen).toEqual({ url: "http://127.0.0.1:47615/v1/voice-chat/session", auth: "Bearer tok-1" });
  });

  it("maps the error codes of the app to the problems", async () => {
    expect(await mintSession(deps(json(409, { code: "no-key" })))).toEqual({ ok: false, problem: "no-key" });
    expect(await mintSession(deps(json(402, { code: "no-credit" })))).toEqual({ ok: false, problem: "no-credit" });
    expect(await mintSession(deps(json(502, { code: "offline" })))).toEqual({ ok: false, problem: "offline" });
    // a 401 with a voice chat code is the OpenAI key being rejected, not the pairing token
    expect(await mintSession(deps(json(401, { code: "key-rejected" })))).toEqual({ ok: false, problem: "key-rejected" });
  });

  it("reports an app that is down, a rejected token, an unpaired extension and a body it cannot read", async () => {
    expect(await mintSession(deps(new TypeError("fetch failed")))).toEqual({ ok: false, problem: "app-not-running" });
    expect(await mintSession(deps(json(401, {})))).toEqual({ ok: false, problem: "unpaired" });
    expect(await mintSession(deps(json(404, { error: { code: "token-rejected", message: "no" } })))).toEqual({ ok: false, problem: "unpaired" });
    expect(await mintSession(deps(json(404, {})))).toEqual({ ok: false, problem: "unavailable" });
    expect(await mintSession({ ...deps(json(200, session)), token: "" })).toEqual({ ok: false, problem: "unpaired" });
    expect(await mintSession(deps(json(200, { nope: 1 })))).toEqual({ ok: false, problem: "unavailable" });
    expect(await mintSession(deps(json(500, "<html>")))).toEqual({ ok: false, problem: "unavailable" });
  });
});

describe("voiceStatus", () => {
  it("reads whether the app has a key", async () => {
    expect(await voiceStatus(deps(json(200, { hasKey: false })))).toEqual({ ok: true, hasKey: false, provider: "openai-realtime" }); // an app from before the choice
    expect(await voiceStatus(deps(json(200, { hasKey: true, provider: "gemini-live" })))).toEqual({ ok: true, hasKey: true, provider: "gemini-live" });
    expect(await voiceStatus(deps(json(200, { hasKey: true, provider: "someone-new" })))).toEqual({ ok: false, problem: "unavailable" }); // never taken for OpenAI
    expect(await voiceStatus(deps(new TypeError("x")))).toEqual({ ok: false, problem: "app-not-running" });
  });
});

describe("connectVoice", () => {
  const req = { provider: "gemini-live", sdp: "offer", instructions: "page", search: false } as const;
  const go = (res: Response | Error) => connectVoice(deps(res), req, new AbortController().signal);

  it("returns the answer of the provider that was asked for, and nothing else", async () => {
    expect(await go(json(200, { provider: "gemini-live", sdp: "answer" }))).toEqual({ ok: true, sdp: "answer" });
    expect(await go(json(200, { provider: "openai-live", sdp: "answer" }))).toEqual({ ok: false, problem: "unavailable" });
    expect(await go(json(200, {}))).toEqual({ ok: false, problem: "unavailable" });
  });

  it("maps the app's codes, a rejected token and an app that is gone", async () => {
    expect(await go(json(409, { code: "provider-changed" }))).toEqual({ ok: false, problem: "provider-changed" });
    expect(await go(json(424, { code: "key-rejected" }))).toEqual({ ok: false, problem: "key-rejected" });
    expect(await go(json(401, {}))).toEqual({ ok: false, problem: "unpaired" });
    expect(await go(new TypeError("x"))).toEqual({ ok: false, problem: "app-not-running" });
  });
});
