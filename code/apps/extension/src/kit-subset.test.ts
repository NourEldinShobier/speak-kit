import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { browserPlatform } from "@speakkit/ui";
import { CONTENT_SECTIONS, kitSubset } from "../build/kit-subset";

const kit = kitSubset(readFileSync(new URL("../../../packages/ui/src/styles.css", import.meta.url), "utf8"));

describe("in-page kit styles keep the per-platform radii", () => {
  test("the content subset carries the macOS defaults and the Windows override", () => {
    expect(kit).toContain(":root,:host{--radius-dialog:16px;--radius-panel:12px;--radius-tray:15px;");
    expect(kit).toContain('[data-platform="win32"]{--radius-window:10px}');
  });

  test("every listed section still exists in the kit", () => {
    const css = readFileSync(new URL("../../../packages/ui/src/styles.css", import.meta.url), "utf8");
    expect(CONTENT_SECTIONS.filter((n) => !css.includes(`/* ---------- ${n}`))).toEqual([]);
    expect(kit).toContain(".lm-toggle__knob{");
  });

  test("browserPlatform maps the user-agent platform to the data-platform value", () => {
    expect(browserPlatform({ userAgentData: { platform: "Windows" }, platform: "Win32" })).toBe("win32");
    expect(browserPlatform({ platform: "MacIntel" })).toBe("darwin");
    expect(browserPlatform({ userAgentData: { platform: "macOS" } })).toBe("darwin");
    expect(browserPlatform({ platform: "Linux x86_64" })).toBe("linux");
    expect(browserPlatform({})).toBe("linux");
  });
});
