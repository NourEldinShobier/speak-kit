import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState } from "../shared/ipc";
import type { Config } from "../shared/schemas";
import { ManagedRuntime } from "effect";
import { DownloadsLive } from "./effect";

// The real server is covered by its own package tests; here createServer is a stand-in that hands out the onError the runtime passes it.
type ServerOptions = { onError?: (e: Error) => void };
const created: ServerOptions[] = [];
vi.mock("@speakkit/server", () => ({
  createServer: (o: ServerOptions) => (created.push(o), { token: "t", listen: async () => {}, close: async () => {}, setIdleUnloadMs() {}, setOnBattery() {} }),
}));
const { ServerRuntime } = await import("./server-lifecycle");

afterEach(() => {
  created.length = 0;
  delete process.env.SPEAKKIT_ENGINE;
  delete process.env.SPEAKKIT_FAKE_STATE;
});

function runtime(dataDir = "d") {
  process.env.SPEAKKIT_ENGINE = "fake";
  const state = { port: 0, serverError: null, health: null, version: "1.0.0", onBattery: false } as unknown as AppState;
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const publish = vi.fn(() => state);
  const config = { setupDone: false } as unknown as Config;
  const api = { health: vi.fn(async () => null) };
  const deps = {
    state,
    config,
    startPort: 47615,
    dataDir,
    modelsDir: path.join(dataDir, "models"),
    engineWorker: new URL("file:///w.js"),
    log,
    api,
    publish,
    downloads: ManagedRuntime.make(DownloadsLive),
    isVisible: () => false,
    onEngineState: vi.fn(),
  };
  return { rt: new ServerRuntime(deps as never), state, log, publish };
}

describe("ServerRuntime", () => {
  it("loads an unloaded engine at startup", async () => {
    process.env.SPEAKKIT_FAKE_STATE = "unloaded";
    const { rt } = runtime();
    await rt.start();
    await vi.waitFor(() => expect(rt.engine?.status().state).toBe("ready"));
  });

  it("reports an error the server raises after it started as a server error, without throwing", async () => {
    const { rt, state, log, publish } = runtime();
    await rt.start();
    expect(state.serverError).toBeNull();
    expect(() => created[0]!.onError!(new Error("EMFILE: too many open files"))).not.toThrow();
    expect(state.serverError).toEqual({ code: "unexpected", args: { detail: "EMFILE: too many open files" } });
    expect(log.error).toHaveBeenCalledWith("server error", "EMFILE: too many open files");
    expect(publish).toHaveBeenCalled();
  });

  it("deletes the downloads, keeps the library and starts the server again", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "sk-rt-"));
    try {
      mkdirSync(path.join(root, "models"));
      mkdirSync(path.join(root, "library"));
      writeFileSync(path.join(root, "models", "m.onnx"), "x");
      writeFileSync(path.join(root, "library", "library.json"), "{}");
      const { rt, state } = runtime(root);
      await rt.start();
      const report = await rt.removeDownloads();
      expect(report.removed).toEqual([{ kind: "models", bytes: 1 }]);
      expect(existsSync(path.join(root, "models"))).toBe(false);
      expect(existsSync(path.join(root, "library", "library.json"))).toBe(true);
      expect(created).toHaveLength(2);
      expect(state.serverError).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
