import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/x", setLoginItemSettings: vi.fn() }, clipboard: {}, shell: {}, systemPreferences: {}, dialog: {}, BrowserWindow: {} }));
const { openConfig } = await import("./config");
const { createAppHandlers } = await import("./handlers");
import type { HandlerDeps } from "./handlers";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "sk-handlers-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

async function setup(onConfigPatch: (p: unknown) => void) {
  const store = await openConfig(dir);
  const publish = vi.fn(() => ({}) as never);
  const d = {
    config: store.config,
    patchStore: store.patch,
    onConfigPatch,
    publish,
    mainWindow: { applyMode: vi.fn() },
    logsDir: dir,
    dataDir: dir,
    modelsDir: dir,
  } as unknown as HandlerDeps;
  return { store, publish, handlers: createAppHandlers(d) as unknown as { applySettings(c: unknown): Promise<unknown> } };
}

describe("patchConfig (applySettings, app keys)", () => {
  it("stores the change, applies it, and publishes", async () => {
    const seen: unknown[] = [];
    const t = await setup((p) => void seen.push(p));
    await t.handlers.applySettings({ speed: 1.5 });
    expect(t.store.config.speed).toBe(1.5);
    expect(seen).toEqual([{ speed: 1.5 }]);
    expect(JSON.parse(await readFile(t.store.path, "utf8")).speed).toBe(1.5);
    expect(t.publish).toHaveBeenCalled();
  });

  it("restores the settings and the file when a feature reacting to the change fails, and publishes nothing", async () => {
    const t = await setup(() => {
      throw new Error("tray broke");
    });
    const before = t.store.config.speed;
    expect(await t.handlers.applySettings({ speed: 2.5 })).toMatchObject({ ok: false, message: expect.stringContaining("settings-write-failed") });
    expect(t.store.config.speed).toBe(before);
    expect(JSON.parse(await readFile(t.store.path, "utf8")).speed).toBe(before);
    expect(t.publish).not.toHaveBeenCalled();
  });
});
