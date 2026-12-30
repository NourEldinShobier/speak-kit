import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { RewriteProviderId, RewriteWriter } from "../../shared/dictation/settings";
import { createOnlineTranscriber } from "./online-transcriber";

const clip = { pcm: new Float32Array(1600).fill(0.5), sampleRate: 16_000, peak: 0.5 };
const ask = { clip, language: "de", live: true };

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

/** A service on this computer; `status` 0 never answers. */
async function fake(status: number, body = '{"text":" Hallo "}') {
  const seen: { url: string; body: string }[] = [];
  server = createServer((req, res) => {
    let got = "";
    req.on("data", (d: Buffer) => (got += d.toString("latin1")));
    req.on("end", () => {
      seen.push({ url: req.url ?? "", body: got });
      if (status) res.writeHead(status).end(body);
    });
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  return { seen, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

function make(baseUrl: string, o: { choice?: RewriteWriter; now?: () => number; timeoutMs?: number; hasKey?: boolean } = {}) {
  const local = { transcribe: vi.fn(async () => ({ ok: true as const, text: "local", model: "small" })) };
  const failed = vi.fn();
  const t = createOnlineTranscriber({
    local,
    choice: () => o.choice ?? "openai",
    target: (_id: RewriteProviderId) => ({ baseUrl, hasKey: async () => o.hasKey ?? true, readKey: async () => "test-key", fetch }),
    failed,
    ...(o.now && { now: o.now }),
    ...(o.timeoutMs && { timeoutMs: o.timeoutMs }),
  });
  return { t, local, failed };
}

describe("createOnlineTranscriber", () => {
  it("sends OpenAI the audio, the model and the language, and nothing else", async () => {
    const f = await fake(200);
    const { t, local } = make(f.baseUrl);
    expect(await t.transcribe({ ...ask, prompt: "secretword" })).toEqual({ ok: true, text: "Hallo", language: "de", model: "gpt-transcribe", online: { service: "openai" } });
    expect(f.seen[0]!.url).toBe("/v1/audio/transcriptions");
    expect([...f.seen[0]!.body.matchAll(/ name="([^"]+)"/g)].map((m) => m[1])).toEqual(["file", "model", "response_format", "languages[]"]);
    expect(f.seen[0]!.body).toContain("audio.wav");
    expect(local.transcribe).not.toHaveBeenCalled();
  });

  it("uses Groq's model and language field, and no language when it is detected", async () => {
    const f = await fake(200);
    const { t } = make(f.baseUrl, { choice: "groq" });
    await t.transcribe(ask);
    await t.transcribe({ ...ask, language: "auto" });
    expect(f.seen[0]!.body).toContain("whisper-large-v3-turbo");
    expect(f.seen[0]!.body).toContain('name="language"');
    expect(f.seen[1]!.body).not.toContain('name="language"');
  });

  it("returns the keyboard layout as the language when that is what was sent", async () => {
    const f = await fake(200);
    const r = await make(f.baseUrl).t.transcribe({ ...ask, language: "keyboard", layout: "de" });
    expect(r).toMatchObject({ ok: true, language: "de" });
  });

  it("sends nothing for a take that is not live, a local choice or a missing key", async () => {
    const f = await fake(200);
    await make(f.baseUrl).t.transcribe({ clip, language: "de" });
    await make(f.baseUrl, { choice: "local" }).t.transcribe(ask);
    await make(f.baseUrl, { hasKey: false }).t.transcribe(ask);
    expect(f.seen).toEqual([]);
  });

  it.each([
    [401, "{}", "refused"],
    [500, "{}", "service-error"],
    [200, "not json", "bad-answer"],
    [0, "", "timeout"],
  ])("does the piece here after status %s (%s), then skips online for a minute", async (status, body, reason) => {
    const f = await fake(status, body);
    let now = 0;
    const { t, failed } = make(f.baseUrl, { now: () => now, timeoutMs: 200 });
    const here = { ok: true, text: "local", model: "small", online: { service: "openai", failed: true } };
    expect(await t.transcribe(ask)).toEqual(here);
    expect(failed).toHaveBeenCalledWith("openai", reason);
    now = 59_000;
    // Nothing is asked during the pause, so the take is not marked.
    expect(await t.transcribe(ask)).toEqual({ ok: true, text: "local", model: "small" });
    expect(f.seen).toHaveLength(1);
    now = 61_000;
    await t.transcribe(ask);
    expect(f.seen).toHaveLength(2);
  });

  it("aborts on cancel and transcribes nothing", async () => {
    const f = await fake(0);
    const { t, local, failed } = make(f.baseUrl);
    const stop = new AbortController();
    const got = t.transcribe({ ...ask, signal: stop.signal, sending: (s) => s && setTimeout(() => stop.abort(), 20) });
    expect(await got).toEqual({ ok: false, code: "failed" });
    expect(local.transcribe).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
