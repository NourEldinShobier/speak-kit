import { ExportJobs } from "../export/jobs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect, Exit, Fiber, Layer } from "effect";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { AppError } from "../../shared/errors";
import { StorageError, toAppError } from "./errors";
import { makeRootRuntime, runApp } from "./runtime";
import type { ConfigStore } from "../config";
import { DownloadsService, ExportService } from "./services";
import { removeDownloads } from "../downloads";

const makeAppRuntime = (exports: Parameters<typeof makeRootRuntime>[0]["exports"]) => makeRootRuntime({ config: {} as ConfigStore, log: { info() {}, warn() {}, error() {} }, exports });
const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));
function dataRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "sk-fx-"));
  roots.push(root);
  for (const rel of ["models/m.bin", "exports/a.wav", "IndexedDB/ocr/e.dat"]) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), "x".repeat(10));
  }
  return root;
}

const exportDeps = (cancelled: string[] = []) => ({
  server: {
    startExport: async () => ({ id: "s1", state: "running", done: 0, total: 1 }) as never,
    exportStatus: async () => ({ id: "s1", state: "running", done: 0, total: 1 }) as never,
    exportAudio: async () => new Uint8Array(),
    cancelExport: async (id: string) => void cancelled.push(id),
  },
  mp3: async () => new Uint8Array(),
  onChange: () => {},
  onDone: () => {},
  pollMs: 5,
});

describe("toAppError", () => {
  it("keeps the code of a wrapped AppError and maps the rest to unexpected", () => {
    const app = new AppError({ code: "file-exists" });
    expect(toAppError(new StorageError({ cause: app }))).toBe(app);
    expect(toAppError(new StorageError({ cause: new Error("boom") })).code).toBe("unexpected");
  });
});

describe("DownloadsService", () => {
  it("measures through the live layer", async () => {
    const root = dataRoot();
    const rt = makeAppRuntime(exportDeps());
    const r = await runApp(rt, DownloadsService.use((s) => s.measure(root)));
    expect(r.modelsBytes).toBe(10);
    await rt.dispose();
  });

  it("swaps to a test layer", async () => {
    const fake = Layer.succeed(DownloadsService)({
      measure: () => Effect.succeed({ modelsBytes: 1, cacheBytes: 2 }),
      remove: () => Effect.fail(new StorageError({ cause: new AppError({ code: "no-audio" }) })),
    });
    const r = await Effect.runPromise(DownloadsService.use((s) => s.measure("x")).pipe(Effect.provide(fake)));
    expect(r).toEqual({ modelsBytes: 1, cacheBytes: 2 });
    const exit = await Effect.runPromiseExit(DownloadsService.use((s) => s.remove("x")).pipe(Effect.provide(fake)));
    expect(Exit.isFailure(exit)).toBe(true);
  });

  it("interrupting the fiber stops removal between folders", async () => {
    const root = dataRoot();
    const removed: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = (async (dir: string) => {
      removed.push(dir);
      await gate;
    }) as never;
    const fiber = Effect.runFork(Effect.tryPromise({ try: (signal) => removeDownloads(root, undefined, slow, signal), catch: (c) => new StorageError({ cause: c }) }));
    await new Promise((r) => setTimeout(r, 20));
    const stopped = Effect.runPromise(Fiber.interrupt(fiber));
    release();
    await stopped;
    expect(removed).toHaveLength(1);
  });

  it("real layer surfaces a failure as AppError", async () => {
    const rt = makeAppRuntime(exportDeps());
    const bad = Effect.fail(new StorageError({ cause: new Error("disk") })) as Effect.Effect<never, StorageError, DownloadsService>;
    await expect(runApp(rt, bad)).rejects.toBeInstanceOf(AppError);
    await rt.dispose();
  });
});

describe("ExportService", () => {
  it("raises the AppError of the job module and cancels running jobs on dispose", async () => {
    const cancelled: string[] = [];
    const rt = makeAppRuntime(exportDeps(cancelled));
    const dir = dataRoot();
    const o = { text: "Hello there.", name: "t", dir, format: "wav", voice: "v", speed: 1, mp3Kbps: 128 } as never;
    await expect(runApp(rt, ExportService.use((s) => s.start({ ...(o as object), text: "" } as never)))).rejects.toMatchObject({ code: "nothing-to-export" });
    await runApp(rt, ExportService.use((s) => s.start(o)));
    await new Promise((r) => setTimeout(r, 30));
    await rt.dispose();
    await new Promise((r) => setTimeout(r, 30));
    expect(cancelled).toContain("s1");
  });

  it("maps a rejecting cancel and a sync throw in start to AppError", async () => {
    const deps = exportDeps();
    deps.server.cancelExport = () => Promise.reject(new Error("boom"));
    const rt = makeAppRuntime(deps);
    await expect(runApp(rt, ExportService.use((s) => s.cancel("x")))).resolves.toBeUndefined();
    const rt2 = makeAppRuntime(Object.assign(new ExportJobs(exportDeps()), { start: () => { throw new Error("sync"); } }));
    const o = { text: "Hello.", name: "t", dir: dataRoot(), format: "wav", voice: "v", speed: 1, mp3Kbps: 128 } as never;
    await expect(runApp(rt2, ExportService.use((s) => s.start(o)))).rejects.toBeInstanceOf(AppError);
    await rt.dispose();
    await rt2.dispose();
  });
});
