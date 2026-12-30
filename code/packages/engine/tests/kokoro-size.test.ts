import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync } from "node:fs";
import { access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { KokoroEngine } from "../src";

const worker = join(import.meta.dirname, "fake-worker.mjs");
const FULL = 177_464_632;
const engines: KokoroEngine[] = [];
const dirs: string[] = [];

function make(bytes?: number, sha256?: string) {
  const modelsDir = mkdtempSync(join(tmpdir(), "kk-size-"));
  dirs.push(modelsDir);
  const file = join(modelsDir, "onnx-community/Kokoro-82M-v1.0-ONNX/onnx/model_uint8.onnx");
  mkdirSync(join(file, ".."), { recursive: true });
  if (bytes !== undefined) {
    const fd = openSync(file, "w");
    ftruncateSync(fd, bytes); // sparse file of the wanted size
    closeSync(fd);
  }
  const e = new KokoroEngine({ modelsDir, workerUrl: worker, isolation: "process", idleUnloadMs: 0, ...(sha256 && { sha256 }) });
  engines.push(e);
  return { e, file };
}
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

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

describe("kokoro model size check", () => {
  it("full size counts as installed", () => {
    expect(make(FULL).e.status().state).toBe("unloaded");
  });

  it("missing file is not installed", () => {
    expect(make().e.status().state).toBe("missing");
  });

  it("truncated file is not installed and is removed on load so it downloads again", async () => {
    const { e, file } = make(95_162_498);
    expect(e.status().state).toBe("missing");
    await e.start(); // the fake host does not download; the truncated file must be gone so the real one would
    expect(await exists(file)).toBe(false);
  });
});

describe("kokoro repair needs proof", () => {
  it("a right-size file with a wrong checksum is removed", async () => {
    const { e, file } = make(FULL, "00".repeat(32));
    await e.start();
    expect(await exists(file)).toBe(false);
  });

  it("a right-size file with no checksum configured is kept", async () => {
    const { e, file } = make(FULL);
    await e.start();
    expect(await exists(file)).toBe(true);
  });
});

describe("streamChunks first sentence", () => {
  it("keeps a ~130 char first sentence whole", async () => {
    const { streamChunks } = await import("../src/kokoro");
    const a = "a".repeat(128) + ".";
    expect(streamChunks(`${a} Second one.`, 120, 300)[0]).toBe(a);
  });
});
