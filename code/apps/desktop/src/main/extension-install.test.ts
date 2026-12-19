import { describe, expect, it, vi } from "vite-plus/test";
import type { Browser } from "./browsers";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/home" }, shell: {}, clipboard: {}, nativeImage: {} }));
const { launchCommand, openExtensionsPage } = await import("./extension-install");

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
    for (const id of ["firefox", "../chrome", "C:\\evil.exe", ""]) expect(await openExtensionsPage(id, { detect: async () => [chrome], launch })).toEqual({ ok: false, error: { code: "browser-not-found" } });
    expect(launch).not.toHaveBeenCalled();
  });
  it("returns a typed error naming the browser when it does not start", async () => {
    expect(await openExtensionsPage("chrome", { detect: async () => [chrome], launch: async () => false })).toEqual({ ok: false, error: { code: "browser-open-failed", args: { name: "Google Chrome" } } });
  });
});
