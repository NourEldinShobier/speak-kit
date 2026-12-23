import * as v from "valibot";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { VOICE_CHAT_ERROR_CODES, voiceChatErrorSchema, voiceChatSessionSchema, type VoiceChatConnect, type VoiceChatErrorCode, type VoiceChatProvider } from "@speakkit/protocol";
import { MintLimiter, type ConnectResult, type MintResult, type VoiceChatService } from "../src/voice-chat";
import { raw, start, type Ctx } from "./harness";

const API_KEY = "sk-proj-LONG_LIVED_KEY_must_never_leave_0123456789";
const SESSION = { clientSecret: "ek_abc123", expiresAt: 1_900_000_000, model: "gpt-realtime-2.1", voice: "marin" } as const;

/** A service that fails with a message containing the API key: the response must still not show it. */
function fakeService(result: MintResult | Error = { ok: true, session: SESSION }, hasKey = true): VoiceChatService & { mints: number } {
  const svc = {
    mints: 0,
    provider: () => "openai-realtime" as const,
    connect: async () => ({ ok: false as const, code: "unavailable" as const }),
    hasKey: async () => hasKey,
    mint: async () => {
      svc.mints++;
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return svc;
}

let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.server.close();
  ctx = undefined;
});
const open = async (voiceChat?: VoiceChatService) => (ctx = await start({}, undefined, voiceChat ? { voiceChat } : {}));
const post = (c: Ctx, headers = c.auth) => fetch(`${c.base}/v1/voice-chat/session`, { method: "POST", headers });

describe("GET /v1/voice-chat/status", () => {
  it("answers whether a key is saved", async () => {
    const c = await open(fakeService(undefined, true));
    const r = await fetch(`${c.base}/v1/voice-chat/status`, { headers: c.auth });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ hasKey: true, provider: "openai-realtime" });
  });

  it("says no key when the app has no voice chat service", async () => {
    const c = await open();
    expect(await (await fetch(`${c.base}/v1/voice-chat/status`, { headers: c.auth })).json()).toEqual({ hasKey: false });
  });
});

describe("POST /v1/voice-chat/session", () => {
  it("returns the client secret, expiry, model and voice, and nothing else", async () => {
    const svc = fakeService();
    const c = await open(svc);
    const r = await post(c);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({ clientSecret: "ek_abc123", expiresAt: 1_900_000_000, model: "gpt-realtime-2.1", voice: "marin" });
    expect(text).not.toContain(API_KEY);
    expect(v.is(voiceChatSessionSchema, JSON.parse(text))).toBe(true);
  });

  const CASES: [VoiceChatErrorCode, number][] = [
    ["no-key", 409],
    ["key-rejected", 424],
    ["no-credit", 402],
    ["rate-limited", 429],
    ["offline", 503],
    ["unavailable", 502],
  ];
  it("covers every error code of the protocol", () => {
    expect(CASES.map(([c]) => c)).toEqual([...VOICE_CHAT_ERROR_CODES]);
  });
  for (const [code, status] of CASES)
    it(`maps ${code} to HTTP ${status} with the code in the body`, async () => {
      const c = await open(fakeService({ ok: false, code }));
      const r = await post(c);
      expect(r.status).toBe(status);
      const body = await r.json();
      expect(body).toEqual({ code, error: { code, message: expect.any(String) } });
      expect(v.is(voiceChatErrorSchema, body)).toBe(true);
    });

  it("turns a failure of the service into unavailable", async () => {
    const c = await open(fakeService(new Error(`boom with ${API_KEY}`)));
    const r = await post(c);
    expect(r.status).toBe(502);
    const text = await r.text();
    expect(JSON.parse(text).code).toBe("unavailable");
    expect(text).not.toContain(API_KEY);
  });

  it("answers 503 unavailable when the app has no voice chat service", async () => {
    const c = await open();
    const r = await post(c);
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe("unavailable");
  });

  it("allows 10 mints a minute and then answers 429 rate-limited with Retry-After, without calling the service", async () => {
    const svc = fakeService();
    const c = await open(svc);
    for (let i = 0; i < 10; i++) expect((await post(c)).status).toBe(200);
    const r = await post(c);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await r.json()).code).toBe("rate-limited");
    expect(svc.mints).toBe(10);
  });

  it("needs the token on both routes", async () => {
    const svc = fakeService();
    const c = await open(svc);
    expect((await post(c, {})).status).toBe(404);
    expect((await fetch(`${c.base}/v1/voice-chat/status`)).status).toBe(404);
    expect(svc.mints).toBe(0);
  });

  it("refuses a web page origin", async () => {
    const svc = fakeService();
    const c = await open(svc);
    const r = await raw(c, "POST", "/v1/voice-chat/session", { Host: `127.0.0.1:${c.server.port}`, ...c.auth, Origin: "https://evil.example" });
    expect(r.status).toBe(403);
    expect(svc.mints).toBe(0);
  });
});

describe("POST /v1/voice-chat/connect", () => {
  const BODY: VoiceChatConnect = { provider: "gemini-live", sdp: "v=0 offer", instructions: "Talk about the page.", search: true };
  const send = (c: Ctx, body: unknown = BODY, headers = c.auth) =>
    fetch(`${c.base}/v1/voice-chat/connect`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  function connecting(result: ConnectResult | Error = { ok: true, sdp: "v=0 answer" }, provider: VoiceChatProvider = "gemini-live") {
    const seen: VoiceChatConnect[] = [];
    const svc: VoiceChatService = {
      ...fakeService(),
      provider: () => provider,
      connect: async (req) => {
        seen.push(req);
        if (result instanceof Error) throw result;
        return result;
      },
    };
    return { svc, seen };
  }

  it("hands the offer to the app and returns only the provider and its answer", async () => {
    const { svc, seen } = connecting();
    const r = await send(await open(svc));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ provider: "gemini-live", sdp: "v=0 answer" });
    expect(seen).toEqual([BODY]);
  });

  it("refuses with provider-changed when another provider is chosen, and passes nothing on", async () => {
    const { svc, seen } = connecting(undefined, "openai-live");
    const r = await send(await open(svc));
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("provider-changed");
    expect(seen).toEqual([]);
  });

  it("answers 400 for a bad body and 413 for one that is too large", async () => {
    const { svc, seen } = connecting();
    const c = await open(svc);
    for (const bad of [{ ...BODY, provider: "openai-realtime" }, { ...BODY, sdp: "" }, { ...BODY, model: "x" }, "not json", {}]) expect((await send(c, bad)).status).toBe(400);
    expect((await send(c, { ...BODY, instructions: "x".repeat(600 * 1024) })).status).toBe(413);
    expect(seen).toEqual([]);
  });

  it.each([
    ["no-key", 409],
    ["key-rejected", 424],
    ["no-credit", 402],
    ["rate-limited", 429],
    ["offline", 503],
    ["unavailable", 502],
    ["provider-changed", 409],
  ] as const)("maps %s to HTTP %i", async (code, status) => {
    const r = await send(await open(connecting({ ok: false, code }).svc));
    expect(r.status).toBe(status);
    expect(await r.json()).toEqual({ code, error: { code, message: expect.any(String) } });
  });

  it("turns a failure of the service into unavailable without its text", async () => {
    const r = await send(await open(connecting(new Error(`boom with ${API_KEY}`)).svc));
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain(API_KEY);
  });

  it("shares the limit of 10 a minute with the client secrets", async () => {
    const { svc, seen } = connecting();
    const c = await open(svc);
    for (let i = 0; i < 4; i++) await post(c);
    for (let i = 0; i < 6; i++) expect((await send(c)).status).toBe(200);
    expect((await send(c)).status).toBe(429);
    expect(seen).toHaveLength(6);
  });

  it("stops the app's call to the provider when the caller hangs up", async () => {
    let started!: (s: AbortSignal) => void;
    const signal = new Promise<AbortSignal>((r) => (started = r));
    const svc: VoiceChatService = { ...connecting().svc, connect: (_req, s) => (started(s), new Promise((r) => s.addEventListener("abort", () => r({ ok: false, code: "offline" })))) };
    const c = await open(svc);
    const ac = new AbortController();
    const headers = { ...c.auth, "Content-Type": "application/json" };
    const r = fetch(`${c.base}/v1/voice-chat/connect`, { method: "POST", headers, body: JSON.stringify(BODY), signal: ac.signal }).catch(() => "gone");
    const s = await signal;
    expect(s.aborted).toBe(false);
    ac.abort();
    expect(await r).toBe("gone");
    await expect.poll(() => s.aborted, { timeout: 2000 }).toBe(true); // well before the 8 s deadline
  });

  it("needs the token, and is unavailable without a voice chat service", async () => {
    const c = await open();
    expect((await send(c, BODY, {})).status).toBe(404);
    expect((await send(c)).status).toBe(503);
  });
});

describe("MintLimiter", () => {
  it("frees a slot when the oldest attempt leaves the window", () => {
    let now = 0;
    const l = new MintLimiter(2, () => now);
    expect([l.take(), l.take(), l.take()]).toEqual([0, 0, 60]);
    now = 59_999;
    expect(l.take()).toBe(1);
    now = 60_000;
    expect(l.take()).toBe(0);
  });
});

describe("POST /v1/voice-chat/mic", () => {
  const send = (c: Ctx, body: string, headers = c.auth) => fetch(`${c.base}/v1/voice-chat/mic`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body });

  it("passes the held flag to the app and answers 204", async () => {
    const seen: boolean[] = [];
    const c = await open({ ...fakeService(), mic: (held) => void seen.push(held) });
    expect((await send(c, '{"held":true}')).status).toBe(204);
    expect((await send(c, '{"held":false}')).status).toBe(204);
    expect(seen).toEqual([true, false]);
  });

  it("answers 400 for a body that is not exactly { held: boolean } and passes nothing on", async () => {
    const seen: boolean[] = [];
    const c = await open({ ...fakeService(), mic: (held) => void seen.push(held) });
    for (const body of ['{"held":"yes"}', "{}", '{"held":true,"x":1}', "not json", "null"]) expect((await send(c, body)).status).toBe(400);
    expect(seen).toEqual([]);
  });

  it("answers 204 when the app does not track the microphone, and needs the token", async () => {
    const c = await open(fakeService());
    expect((await send(c, '{"held":true}')).status).toBe(204);
    expect((await send(c, '{"held":true}', {})).status).toBe(404);
  });
});
