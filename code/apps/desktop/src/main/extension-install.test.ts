import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import type { Browser } from "./browsers";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/home" }, shell: {}, clipboard: {}, nativeImage: {} }));
const { folderActions, launchCommand, openExtensionsPage } = await import("./extension-install");

const chrome: Browser = { id: "chrome", name: "Google Chrome", exe: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", scheme: "chrome" };
const edge: Browser = { id: "edge", name: "Microsoft Edge", exe: "C:\\Edge\\msedge.exe", scheme: "edge" };

describe("launchCommand", () => {
  it("starts the browser's own program with its own extensions page", () => {
    expect(launchCommand(chrome, "win32")).toEqual({ file: chrome.exe, args: ["chrome://extensions"] });
    expect(launchCommand(edge, "win32")).toEqual({ file: edge.exe, args: ["edge://extensions"] });
  });
  it("uses open -a with the app folder on macOS", () => {
    expect(launchCommand({ ...chrome, exe: "/Applications/Google Chrome.app" }, "darwin")).toEqual({ file: "open", args: ["-a", "/Applications/Google Chrome.app", "chrome://extensions"] });
  });
});

describe("openExtensionsPage", () => {
  it("launches only a detected browser, with the exact argv", async () => {
    const launch = vi.fn(async () => true);
    expect(await openExtensionsPage("edge", { detect: async () => [chrome, edge], launch, platform: "win32" })).toEqual({ ok: true, browser: "edge" });
    expect(launch).toHaveBeenCalledExactlyOnceWith(edge.exe, ["edge://extensions"]);
  });
  it("rejects an id that was not detected and starts nothing", async () => {
    const launch = vi.fn(async () => true);
    for (const id of ["firefox", "../chrome", "C:\\evil.exe", ""])
      expect(await openExtensionsPage(id, { detect: async () => [chrome], launch })).toEqual({ ok: false, error: { code: "browser-not-found" } });
    expect(launch).not.toHaveBeenCalled();
  });
  it("returns a typed error naming the browser when it does not start", async () => {
    expect(await openExtensionsPage("chrome", { detect: async () => [chrome], launch: async () => false })).toEqual({
      ok: false,
      error: { code: "browser-open-failed", args: { name: "Google Chrome" } },
    });
  });
});

describe("folderActions", () => {
  const deps = () => ({ writeText: vi.fn(), showItem: vi.fn(), openPath: vi.fn(async () => "") });
  const withDir = async (manifest: boolean) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "sk-act-"));
    await mkdir(dir, { recursive: true });
    if (manifest) await writeFile(path.join(dir, "manifest.json"), "{}");
    return dir;
  };
  it("copy and show succeed on a complete folder, selecting manifest.json", async () => {
    const dir = await withDir(true);
    const d = deps();
    const a = folderActions(Promise.resolve({ dir, failed: false }), d);
    expect(await a.copy()).toEqual({ ok: true });
    expect(d.writeText).toHaveBeenCalledWith(dir);
    expect(await a.show()).toEqual({ ok: true });
    expect(d.showItem).toHaveBeenCalledWith(path.join(dir, "manifest.json"));
    await rm(dir, { recursive: true });
  });
  it("a folder without manifest.json is an error; show still opens the folder", async () => {
    const dir = await withDir(false);
    const d = deps();
    const a = folderActions(Promise.resolve({ dir, failed: false }), d);
    expect(await a.copy()).toEqual({ ok: false, reason: "missing" });
    expect(d.writeText).not.toHaveBeenCalled();
    expect(await a.show()).toEqual({ ok: false, reason: "missing" });
    expect(d.openPath).toHaveBeenCalledWith(dir);
    expect(d.showItem).not.toHaveBeenCalled();
    await rm(dir, { recursive: true });
  });
  it("no folder at all (not built, copy failed) is an error and touches nothing", async () => {
    const d = deps();
    const a = folderActions(Promise.resolve({ dir: null, failed: true }), d);
    expect(await a.copy()).toEqual({ ok: false, reason: "missing" });
    expect(await a.show()).toEqual({ ok: false, reason: "missing" });
    expect(d.writeText).not.toHaveBeenCalled();
    expect(d.openPath).not.toHaveBeenCalled();
  });
  it("waits for the folder to be prepared before acting", async () => {
    const dir = await withDir(true);
    const d = deps();
    let release!: (r: { dir: string; failed: boolean }) => void;
    const a = folderActions(new Promise((r) => (release = r)), d);
    const p = a.copy();
    await new Promise((r) => setTimeout(r, 20));
    expect(d.writeText).not.toHaveBeenCalled();
    release({ dir, failed: false });
    expect(await p).toEqual({ ok: true });
    await rm(dir, { recursive: true });
  });
});
