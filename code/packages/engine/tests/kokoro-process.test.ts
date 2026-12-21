import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { KokoroEngine, streamChunks } from "../src";

const worker = join(import.meta.dirname, "fake-worker.mjs");
const engines: KokoroEngine[] = [];
const dirs: string[] = [];

function make() {
  const modelsDir = mkdtempSync(join(tmpdir(), "kk-"));
  dirs.push(modelsDir);
  const onnx = join(modelsDir, "onnx-community/Kokoro-82M-v1.0-ONNX/onnx");
  mkdirSync(onnx, { recursive: true });
  const fd = openSync(join(onnx, "model_uint8.onnx"), "w");
  ftruncateSync(fd, 177_464_632); // full catalog size, sparse
  closeSync(fd);
  const e = new KokoroEngine({ modelsDir, workerUrl: worker, isolation: "process", idleUnloadMs: 0 });
  engines.push(e);
  return e;
}
const speak = (e: KokoroEngine, text: string) => e.synthesize(text, { voice: "af_heart", speed: 1 });

afterEach(async () => {
  await Promise.all(engines.splice(0).map((e) => e.close()));
  await Promise.all(
    dirs.splice(0).map((d) =>
      rm(d, { recursive: true, force: true }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "EBUSY" && err.code !== "EPERM") throw err;
      }),
    ),
  );
});

describe("model host as a child process", () => {
  it("synthesizes through the host", async () => {
    const e = make();
    const r = await speak(e, "hello");
    expect(r.pcm).toHaveLength(100);
    expect(e.workerPid).toBeTypeOf("number");
  });

  it("a host killed mid-stream rejects the request, unloads, and the next request starts a new host", async () => {
    const e = make();
    await speak(e, "warm up");
    const pid = e.workerPid!;
    const pending = speak(e, "hang until killed");
    pending.catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    process.kill(pid);
    await expect(pending).rejects.toThrow(/worker exited with code/);
    await vi.waitFor(() => expect(e.status().state).toBe("unloaded"));
    expect((await speak(e, "again")).pcm).toHaveLength(100);
    expect(e.workerPid).not.toBe(pid);
  });

  it("stops restarting the host after three crashes in five minutes", async () => {
    const e = make();
    for (let i = 0; i < 3; i++) {
      await speak(e, "warm up");
      const pending = speak(e, "hang");
      pending.catch(() => {});
      await new Promise((r) => setTimeout(r, 50));
      process.kill(e.workerPid!);
      await expect(pending).rejects.toThrow(/worker exited/);
    }
    await vi.waitFor(() => expect(e.status().state).toBe("error"));
    await expect(speak(e, "no")).rejects.toThrow("engine is error");
  });
});

describe("streaming", () => {
  it("yields a short first chunk before the rest and joins to the same audio as synthesize", async () => {
    const e = make();
    await speak(e, "warm up");
    const text = `${"First sentence goes here. ".repeat(8)}${"Second part is longer. ".repeat(30)}`;
    const chunks: Int16Array[] = [];
    for await (const c of e.synthesizeStream(text, { voice: "af_heart", speed: 1 })) chunks.push(c.pcm);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0]).toHaveLength(100);
    expect((await e.synthesize(text, { voice: "af_heart", speed: 1 })).pcm).toHaveLength(chunks.reduce((n, c) => n + c.length, 0));
  });

  it("streamChunks keeps the first chunk under the first limit", () => {
    const [head, ...rest] = streamChunks("One. ".repeat(100), 120, 300);
    expect(head!.length).toBeLessThanOrEqual(120);
    expect(rest.every((r) => r.length <= 300)).toBe(true);
    expect(streamChunks("  ", 120, 300)).toEqual([]);
  });
});
