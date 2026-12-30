import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { keyStores, openAiKeyFile, type SafeStorageLike } from "../voice-chat/key-store";
import { isSafeBaseUrl, type RewriteFailureReason } from "./openai-rewriter";
import { createRewriteProviders } from "./rewrite-providers";

const KEY = "sk-fake0000000000000000";
const GROQ_KEY = "gsk_fake00000000000000000";
const safe = (on = true): SafeStorageLike => ({
  isEncryptionAvailable: () => on,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString("base64")}`),
  decryptString: (b) => Buffer.from(b.toString().slice(4), "base64").toString(),
});

/** A fake service on this computer: it accepts the two fake keys and answers as told. */
const fake = { status: 200, hang: false, listed: ["gpt-5-old", "gpt-6-luna", "openai/gpt-oss-20b"], seen: [] as { url: string; auth: string; body: string }[] };
let server: Server;
let base: string;
let dir: string;

beforeEach(async () => {
  Object.assign(fake, { status: 200, hang: false, seen: [] });
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const auth = req.headers.authorization ?? "";
      fake.seen.push({ url: req.url!, auth, body });
      if (fake.hang) return;
      const known = auth === `Bearer ${KEY}` || auth === `Bearer ${GROQ_KEY}`;
      res.statusCode = known ? fake.status : 401;
      res.end(JSON.stringify(req.url === "/v1/models" ? { data: fake.listed.map((id) => ({ id })) } : { choices: [{ message: { content: "Hello there." } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  dir = await mkdtemp(path.join(tmpdir(), "sk-providers-"));
});
afterEach(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const make = (encrypts = true) => createRewriteProviders({ stores: keyStores(dir, safe(encrypts)), baseUrls: { openai: base, groq: base } });
const say = (signal = new AbortController().signal) => ({ text: "hello there", signal });

describe("rewrite providers", () => {
  it("allows https, and plain http only to this computer", () => {
    expect(["https://api.groq.com/openai/v1", "http://127.0.0.1:1/v1", "http://localhost/v1", "http://[::1]:1"].every(isSafeBaseUrl)).toBe(true);
    expect(["http://api.openai.com/v1", "http://127.0.0.1.example.com", "ftp://localhost", "nonsense"].some(isSafeBaseUrl)).toBe(false);
  });

  it("tells works, refused and unreachable apart, and saves only a key that works", async () => {
    const p = make();
    expect(await p.saveKey("openai", "sk-wrong00000000000000000")).toEqual({ ok: false, code: "refused" });
    expect(await readdir(dir)).toEqual([]);
    expect(await p.testKey("openai", KEY)).toEqual({ ok: true, model: "gpt-6-luna" });
    fake.status = 503;
    expect(await p.testKey("openai", KEY)).toEqual({ ok: false, code: "unreachable" });
    server.closeAllConnections();
    server.close();
    expect(await p.saveKey("openai", KEY)).toEqual({ ok: false, code: "unreachable" });
    expect(await p.testKey("groq")).toEqual({ ok: false, code: "no-key" });
  });

  it("keeps one encrypted file per service, never lists a key, and removes its own only", async () => {
    const p = make();
    expect(await p.saveKey("openai", KEY)).toMatchObject({ ok: true });
    expect(await p.saveKey("groq", GROQ_KEY)).toEqual({ ok: true, model: "openai/gpt-oss-20b" });
    expect((await readdir(dir)).toSorted()).toEqual(["groq-key.bin", "openai-key.bin"]);
    expect(await readFile(path.join(dir, "groq-key.bin"), "utf8")).not.toContain(GROQ_KEY);
    const listed = await make().list("groq");
    expect(listed).toMatchObject({
      writer: "groq",
      providers: [
        { id: "openai", hasKey: true },
        { id: "groq", hasKey: true },
      ],
    });
    expect(JSON.stringify(listed)).not.toContain("fake0000");
    await p.removeKey("groq");
    expect(await readdir(dir)).toEqual(["openai-key.bin"]);
    expect((await p.list("groq")).writer).toBe("local");
  });

  it("moves the key saved before there was a second service", async () => {
    await writeFile(path.join(dir, "voice-chat-key.bin"), safe().encryptString(KEY));
    expect(await keyStores(dir, safe(), await openAiKeyFile(dir)).openai.read()).toBe(KEY);
    expect(await readdir(dir)).toEqual(["openai-key.bin"]);
  });

  it("saves nothing and offers no service when the computer cannot encrypt", async () => {
    const p = make(false);
    expect(await p.saveKey("openai", KEY)).toEqual({ ok: false, code: "encryption-unavailable" });
    expect(await p.list("openai")).toMatchObject({ canEncrypt: false, writer: "local" });
    expect(fake.seen).toEqual([]);
  });

  it("sends the text to the chosen service with a listed model", async () => {
    const p = make();
    await p.saveKey("groq", GROQ_KEY);
    const reasons: RewriteFailureReason[] = [];
    expect(await p.rewriter("groq", (r) => reasons.push(r)).rewrite(say())).toBe("Hello there.");
    expect(fake.seen.at(-1)).toMatchObject({ url: "/v1/chat/completions", auth: `Bearer ${GROQ_KEY}` });
    expect(JSON.parse(fake.seen.at(-1)!.body)).toMatchObject({ model: "openai/gpt-oss-20b", include_reasoning: false });
    expect(reasons).toEqual([]);
  });

  it("names the reason of a failure, without the key, and reports no skip", async () => {
    const p = make();
    await p.saveKey("openai", KEY);
    const reasons: RewriteFailureReason[] = [];
    const w = p.rewriter("openai", (r) => reasons.push(r));
    await expect(p.rewriter("groq", (r) => reasons.push(r)).rewrite(say())).rejects.toThrow("no-key");
    for (const [status, reason] of [
      [401, "refused"],
      [402, "no-credit"],
      [429, "rate-limited"],
      [500, "service-error"],
      [404, "no-model"],
    ] as const) {
      fake.status = status;
      const error = await w.rewrite(say()).catch((e: Error) => e);
      expect((error as Error).message).toBe(reason);
    }
    expect(reasons).toEqual(["no-key", "refused", "no-credit", "rate-limited", "service-error", "no-model"]);

    fake.status = 200;
    fake.hang = true;
    reasons.length = 0;
    const skip = new AbortController();
    const skipped = w.rewrite(say(skip.signal));
    skip.abort();
    await expect(skipped).rejects.toThrow();
    expect(reasons).toEqual([]);
    const late = new AbortController();
    const timedOut = w.rewrite(say(late.signal));
    late.abort(new DOMException("late", "TimeoutError"));
    await expect(timedOut).rejects.toThrow("timeout");
    expect(reasons).toEqual(["timeout"]);
  });
});
