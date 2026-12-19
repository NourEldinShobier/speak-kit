import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

/** Files that may call a window or tray constructor themselves, with why. Everything else goes through the helper. */
const ALLOWED: Record<string, string> = {
  "secure-window.ts": "the one window factory: sets `icon: appIcon()` (dev badge in the dev app)",
  "tray.ts": "the one tray factory: builds its image with trayIcon(), which has the dev badge and the fallback",
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe("every native window carries the app icon", () => {
  const files = walk(path.join(import.meta.dirname, "..")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

  it("creates BrowserWindow and Tray only in the allow-listed factories", () => {
    const offenders = files.filter((f) => /new (BrowserWindow|Tray)\(/.test(readFileSync(f, "utf8")) && !(path.basename(f) in ALLOWED)).map((f) => path.relative(import.meta.dirname, f));
    expect(offenders).toEqual([]);
  });

  it("the factories use the icon helpers", () => {
    expect(readFileSync(path.join(import.meta.dirname, "secure-window.ts"), "utf8")).toContain("icon: appIcon()");
    expect(readFileSync(path.join(import.meta.dirname, "tray.ts"), "utf8")).toContain("new Tray(trayIcon(");
  });

  it("notifications carry the icon", () => {
    expect(readFileSync(path.join(import.meta.dirname, "desktop-toasts.ts"), "utf8")).toContain("icon: appIcon()");
  });
});
