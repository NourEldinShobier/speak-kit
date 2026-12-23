import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { parseConfig } from "../../shared/schemas";
import { KeyStore, type SafeStorageLike } from "./key-store";
import { NETWORK_HOSTS } from "../../shared/settings/network";
import { createVoiceChat } from "./service";

const KEY = "sk-proj-Service_Key-0123456789abcdef";
const safe: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`ENC1:${Buffer.from(s).reverse().toString("base64")}`),
  decryptString: (b) => Buffer.from(b.toString().slice(5), "base64").reverse().toString(),
};

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "speakkit-vc-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function setup(fetchFn?: typeof fetch, canEncrypt = true) {
  const config = parseConfig({});
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const saveConfig = vi.fn();
  const store = (file: string) => new KeyStore(path.join(dir, file), { ...safe, isEncryptionAvailable: () => canEncrypt });
  const stores = { openai: store("key.bin"), google: store("google-key.bin") };
  const vc = createVoiceChat({
    stores,
    config,
    saveConfig,
    log,
    writerModel: async () => ({ ok: true, model: "writer-x", params: { reasoning_effort: "none" } }),
    baseUrl: "http://openai.test",
    googleBaseUrl: "http://google.test",
    ...(fetchFn ? { fetch: fetchFn } : {}),
  });
  return { vc, config, log, saveConfig };
}
const secretReply = () => new Response(JSON.stringify({ value: "ek_abc", expires_at: 1_900_000_000 }), { status: 200 });
const abort = () => new AbortController().signal;

describe("voice chat service", () => {
  it("reports only whether a key is saved, never the key", async () => {
    const { vc } = setup();
    expect(await vc.status()).toEqual({ hasKey: false, canEncrypt: true });
    expect(await vc.setKey(KEY)).toEqual({ ok: true });
    const status = await vc.status();
    expect(status).toEqual({ hasKey: true, canEncrypt: true });
    expect(JSON.stringify(status)).not.toContain("sk-");
    expect(await vc.removeKey()).toEqual({ hasKey: false, canEncrypt: true });
  });

  it("refuses to save when this computer cannot encrypt, and writes nothing", async () => {
    const { vc } = setup(undefined, false);
    expect(await vc.setKey(KEY)).toEqual({ ok: false, code: "encryption-unavailable" });
    expect(await readdir(dir)).toEqual([]);
    expect(await vc.status()).toEqual({ hasKey: false, canEncrypt: false });
  });

  it("refuses a value that is not the shape of a key", async () => {
    const { vc } = setup();
    expect(await vc.setKey("hello world")).toEqual({ ok: false, code: "save-failed" });
    expect(await readdir(dir)).toEqual([]);
  });

  it("stores the trimmed key encrypted, and neither the config nor the log holds it", async () => {
    const calls: string[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      calls.push((init.headers as Record<string, string>).Authorization!);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const { vc, config, log } = setup(fetchFn);
    await vc.setKey(`  ${KEY}\n`);
    expect(JSON.stringify(config)).not.toContain(KEY);
    expect((await readFile(path.join(dir, "key.bin"))).includes(Buffer.from(KEY))).toBe(false);
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls, log.error.mock.calls])).not.toContain(KEY);
    expect(await vc.testKey()).toEqual({ ok: true });
    expect(calls).toEqual([`Bearer ${KEY}`]);
  });

  it("mints with the saved key and the configured voice", async () => {
    const calls: { url: string; auth: string; body: { session: { model: string; audio: { output: { voice: string } } } } }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: (init.headers as Record<string, string>).Authorization!, body: JSON.parse(init.body as string) });
      return secretReply();
    }) as unknown as typeof fetch;
    const { vc, config, saveConfig } = setup(fetchFn);
    await vc.setKey(KEY);
    vc.setVoice("cedar");
    expect(config.voiceChatVoice).toBe("cedar");
    expect(saveConfig).toHaveBeenCalledOnce();
    const r = await vc.server.mint(abort());
    expect(r).toEqual({ ok: true, session: { clientSecret: "ek_abc", expiresAt: 1_900_000_000, model: "gpt-realtime-2.1", voice: "cedar" } });
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: "http://openai.test/v1/realtime/client_secrets", auth: `Bearer ${KEY}` });
    expect(calls[0]!.body.session).toMatchObject({ model: "gpt-realtime-2.1", audio: { output: { voice: "cedar" } } });
  });

  it("answers no-key without calling OpenAI when nothing is saved", async () => {
    const fetchFn = vi.fn(async () => secretReply());
    const { vc } = setup(fetchFn as unknown as typeof fetch);
    expect(await vc.server.hasKey()).toBe(false);
    expect(await vc.server.mint(abort())).toEqual({ ok: false, code: "no-key" });
    expect(await vc.testKey()).toEqual({ ok: false, code: "no-key" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("passes a refusal from OpenAI on as a code and logs the code only", async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ error: { code: "insufficient_quota", message: `quota for ${KEY}` } }), { status: 429 })) as unknown as typeof fetch;
    const { vc, log } = setup(fetchFn);
    await vc.setKey(KEY);
    expect(await vc.server.mint(abort())).toEqual({ ok: false, code: "no-credit" });
    expect(log.warn.mock.calls).toEqual([["voice chat: client secret refused", "no-credit"]]);
  });

  it("tests the key against OpenAI", async () => {
    const { vc } = setup((async () => new Response("{}", { status: 401 })) as unknown as typeof fetch);
    await vc.setKey(KEY);
    expect(await vc.testKey()).toEqual({ ok: false, code: "key-rejected" });
  });

  it("writes notes with the chosen writer model and its request fields", async () => {
    let body: unknown;
    const { vc } = setup((async (_: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return Response.json({ choices: [{ message: { content: "{}" } }] });
    }) as typeof fetch);
    await vc.setKey(KEY);
    expect(await vc.complete("s", "u", new AbortController().signal)).toEqual({ ok: true, value: "{}" });
    expect(body).toMatchObject({ model: "writer-x", reasoning_effort: "none" });
  });
});

describe("the Privacy page", () => {
  it("lists every host voice chat can call", async () => {
    const files = (await readdir(import.meta.dirname)).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const code = (await Promise.all(files.map((f) => readFile(path.join(import.meta.dirname, f), "utf8")))).join("\n");
    const hosts = [...code.matchAll(/["'`]https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
    expect(hosts.toSorted()).toEqual(["api.openai.com", "generativelanguage.googleapis.com"]);
    for (const h of hosts) expect(NETWORK_HOSTS.map((n) => n.host)).toContain(h);
  });
});

describe("other providers", () => {
  const GOOGLE_KEY = "AIza.Fake_Google-key-0123456789";
  const REQ = { sdp: "v=0 SECRET-OFFER", instructions: "SECRET-PAGE text", search: true };
  interface Seen {
    url: string;
    init: RequestInit;
    body: { model?: string; system_instruction?: string; offer_sdp?: string; transport?: unknown; session: { model: string; instructions: string; delegation: { responses: { tools: unknown[] } } } };
  }
  /** Answers each call with the next reply; a call after the last one is a failure of the test. */
  function fake(...replies: [number, unknown][]) {
    const seen: Seen[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen.push({ url, init, body: init.body ? JSON.parse(init.body as string) : undefined });
      const next = replies.shift();
      if (!next) throw new Error("no more replies");
      return Response.json(next[1], { status: next[0] });
    }) as unknown as typeof fetch;
    return { seen, fetchFn };
  }
  const MODEL_OK: [number, unknown] = [200, { name: "models/gemini-live-1" }];

  it("uses the mini model for a client secret when it is chosen", async () => {
    const { seen, fetchFn } = fake([200, { value: "ek_abc", expires_at: 1_900_000_000 }]);
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    vc.setProvider("openai-realtime-mini");
    expect(await vc.server.mint(abort())).toMatchObject({ ok: true, session: { model: "gpt-realtime-2.1-mini" } });
    expect(seen[0]!.body.session.model).toBe("gpt-realtime-2.1-mini");
  });

  it("gives no client secret and calls nobody while a model of the other kind is chosen", async () => {
    const { seen, fetchFn } = fake();
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    for (const p of ["openai-live", "gemini-live"] as const) {
      vc.setProvider(p);
      expect(await vc.server.mint(abort())).toEqual({ ok: false, code: "unavailable" });
    }
    expect(seen).toEqual([]);
  });

  it("does not open a session at a provider that is not the chosen one", async () => {
    const { seen, fetchFn } = fake();
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    expect(await vc.server.connect({ provider: "openai-live", ...REQ }, abort())).toEqual({ ok: false, code: "provider-changed" });
    expect(seen).toEqual([]);
  });

  it("opens a GPT-Live session with the OpenAI key", async () => {
    const { seen, fetchFn } = fake([201, { session: { id: "s1" }, transport: { type: "webrtc", sdp: "v=0 answer" } }]);
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    vc.setProvider("openai-live");
    vc.setVoice("cedar");
    expect(await vc.server.connect({ provider: "openai-live", ...REQ }, abort())).toEqual({ ok: true, sdp: "v=0 answer" });
    const [c] = seen;
    expect(c).toMatchObject({ url: "http://openai.test/v1/live/sessions", init: { method: "POST", redirect: "error", headers: { Authorization: `Bearer ${KEY}` } } });
    expect(c!.body.transport).toEqual({ type: "webrtc", sdp: REQ.sdp });
    expect(c!.body.session).toMatchObject({
      model: "gpt-live-1.2",
      store: false,
      audio: { output: { voice: "cedar" } },
      client: { data_channel: { allowed_client_events: ["session.close", "response.item.create", "response.create"] } },
      delegation: { type: "responses", responses: { model: "gpt-6-luna", tools: [{ type: "function", name: "search_page" }] } },
    });
    expect(c!.body.session.instructions).toMatch(/^SECRET-PAGE text\n\nThe page is long\./);
  });

  it("a short page gets no search tool, and the delegation stays set", async () => {
    const { seen, fetchFn } = fake([201, { transport: { type: "webrtc", sdp: "a" } }]);
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    vc.setProvider("openai-live");
    await vc.server.connect({ provider: "openai-live", ...REQ, search: false }, abort());
    expect(seen[0]!.body.session.delegation.responses.tools).toEqual([]);
    expect(seen[0]!.body.session.instructions).toContain("Do not ask the backend.");
  });

  it("opens a Gemini session with the Google key, which never goes to the exchange or the answer", async () => {
    const { seen, fetchFn } = fake(MODEL_OK, [200, { id: "int/1" }], [200, { auth_token: "auth_tokens/abc" }], [200, { answer_sdp: "v=0 answer" }]);
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    expect(await vc.setKey(GOOGLE_KEY, "google")).toEqual({ ok: true });
    vc.setProvider("gemini-live");
    expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, abort())).toEqual({ ok: true, sdp: "v=0 answer" });
    const [, create, token, exchange] = seen;
    expect(create!.url).toBe("http://google.test/v1beta/interactions");
    expect(create!.body).toMatchObject({ model: "gemini-live-1", store: false, system_instruction: REQ.instructions, tools: [{ name: "search_page" }], generation_config: { thinking_level: "low" } });
    expect(token!.url).toBe("http://google.test/v1beta/interactions/int%2F1/auth_tokens");
    expect(exchange!.url).toBe("http://google.test/v1beta/interactions/int%2F1:webrtc?auth_token=auth_tokens%2Fabc");
    expect(exchange!.body).toEqual({ offer_sdp: REQ.sdp });
    for (const c of [create!, token!]) expect(c.init.headers).toMatchObject({ "x-goog-api-key": GOOGLE_KEY });
    expect(JSON.stringify(exchange)).not.toContain(GOOGLE_KEY);
    for (const c of seen) expect(c.init.redirect).toBe("error");
    expect(JSON.stringify(seen)).not.toContain(KEY); // the OpenAI key does not reach Google
  });

  it("a short page asks Gemini for no tools and no thinking level", async () => {
    const { seen, fetchFn } = fake(MODEL_OK, [500, {}]);
    const { vc } = setup(fetchFn);
    await vc.setKey(GOOGLE_KEY, "google");
    vc.setProvider("gemini-live");
    expect(await vc.server.connect({ provider: "gemini-live", ...REQ, search: false }, abort())).toEqual({ ok: false, code: "unavailable" });
    expect(seen).toHaveLength(2); // not retried, and nobody else is asked
    expect(Object.keys(seen[1]!.body)).toEqual(["model", "store", "system_instruction"]);
  });

  it.each([
    [401, "key-rejected"],
    [403, "key-rejected"],
    [402, "no-credit"],
    [429, "rate-limited"],
    [400, "unavailable"],
    [500, "unavailable"],
  ] as const)("a create call answered with %i is %s, and only the code is logged", async (status, code) => {
    const { fetchFn } = fake(MODEL_OK, [status, { error: { message: `no ${GOOGLE_KEY} ${REQ.instructions}` } }]);
    const { vc, log } = setup(fetchFn);
    await vc.setKey(GOOGLE_KEY, "google");
    vc.setProvider("gemini-live");
    expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, abort())).toEqual({ ok: false, code });
    expect(log.warn.mock.calls).toEqual([["voice chat: session refused", code]]);
    expect(log.error).not.toHaveBeenCalled();
  });

  it("a refused token is not reported as a refused key, and an answer without the SDP is unavailable", async () => {
    for (const last of [
      [401, {}],
      [200, {}],
    ] as [number, unknown][]) {
      const { vc } = setup(fake(MODEL_OK, [200, { id: "i" }], [200, { auth_token: "t" }], last).fetchFn);
      await vc.setKey(GOOGLE_KEY, "google");
      vc.setProvider("gemini-live");
      expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, abort())).toEqual({ ok: false, code: "unavailable" });
    }
  });

  it("deletes a Gemini interaction nobody can join, once, with the key and also when the request was aborted", async () => {
    for (const replies of [
      [[500, {}]],
      [
        [200, { auth_token: "t" }],
        [500, {}],
      ],
    ] as [number, unknown][][]) {
      const { seen, fetchFn } = fake(MODEL_OK, [200, { id: "int/1" }], ...replies, [200, {}]);
      const { vc } = setup(fetchFn);
      await vc.setKey(GOOGLE_KEY, "google");
      vc.setProvider("gemini-live");
      expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, abort())).toEqual({ ok: false, code: "unavailable" });
      const gone = seen.filter((c) => c.init.method === "DELETE");
      expect(gone.map((c) => c.url)).toEqual(["http://google.test/v1beta/interactions/int%2F1"]);
      expect(gone[0]!.init.headers).toEqual({ "x-goog-api-key": GOOGLE_KEY });
    }
    const ac = new AbortController();
    const deleted: boolean[] = [];
    const { vc } = setup((async (url: string, init: RequestInit) => {
      if (init.method === "DELETE") deleted.push(init.signal!.aborted);
      if (!url.endsWith("/auth_tokens")) return Response.json({ id: "i" });
      ac.abort();
      throw new Error("aborted");
    }) as unknown as typeof fetch);
    await vc.setKey(GOOGLE_KEY, "google");
    vc.setProvider("gemini-live");
    expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, ac.signal)).toEqual({ ok: false, code: "offline" });
    expect(deleted).toEqual([false]);
  });

  it("an aborted request or a dead connection is offline", async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_ok, no) => (init.signal!.aborted ? no(new Error("aborted")) : init.signal!.addEventListener("abort", () => no(new Error("aborted")))))) as unknown as typeof fetch;
    const { vc } = setup(hang);
    await vc.setKey(KEY);
    vc.setProvider("openai-live");
    const ac = new AbortController();
    const r = vc.server.connect({ provider: "openai-live", ...REQ }, ac.signal);
    ac.abort();
    expect(await r).toEqual({ ok: false, code: "offline" });
  });

  it("needs the key of the chosen company", async () => {
    const { seen, fetchFn } = fake();
    const { vc } = setup(fetchFn);
    await vc.setKey(KEY);
    vc.setProvider("gemini-live");
    expect(await vc.server.hasKey()).toBe(false);
    expect(await vc.server.connect({ provider: "gemini-live", ...REQ }, abort())).toEqual({ ok: false, code: "no-key" });
    expect(seen).toEqual([]);
  });

  it.each([
    [400, "key-rejected"],
    [401, "key-rejected"],
    [403, "key-rejected"],
    [429, "rate-limited"],
    [503, "unavailable"],
  ] as const)("a Google key whose test answers %i is not saved (%s)", async (status, code) => {
    const { seen, fetchFn } = fake([status, {}]);
    const { vc } = setup(fetchFn);
    expect(await vc.setKey(GOOGLE_KEY, "google")).toEqual({ ok: false, code });
    expect(seen[0]).toMatchObject({ url: "http://google.test/v1beta/models/gemini-live-1", init: { method: "GET", headers: { "x-goog-api-key": GOOGLE_KEY } } });
    expect(await readdir(dir)).toEqual([]);
  });

  it("keeps the two keys apart: removing one leaves the other", async () => {
    const { vc } = setup(fake(MODEL_OK).fetchFn);
    await vc.setKey(KEY);
    await vc.setKey(GOOGLE_KEY, "google");
    expect((await readdir(dir)).toSorted()).toEqual(["google-key.bin", "key.bin"]);
    expect(await vc.removeKey("google")).toEqual({ hasKey: false, canEncrypt: true });
    expect(await vc.status()).toEqual({ hasKey: true, canEncrypt: true });
  });

  it("does not test or save a Google key when this computer cannot encrypt", async () => {
    const { seen, fetchFn } = fake();
    const { vc } = setup(fetchFn, false);
    expect(await vc.setKey(GOOGLE_KEY, "google")).toEqual({ ok: false, code: "encryption-unavailable" });
    expect(seen).toEqual([]);
  });
});
