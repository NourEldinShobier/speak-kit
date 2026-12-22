import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const css = readFileSync(new URL("./dictation.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** The declarations of the rule that starts with exactly this selector. */
const rule = (selector: string): string => css.split(/\n(?=[.@])/).find((block) => block.startsWith(`${selector} {`)) ?? "";

describe("dictation styles", () => {
  it("shows the invalid-hotkey message in the Hotkey row, not pinned to a distant ancestor", () => {
    expect(rule(".dict-hotkey__problem")).not.toBe("");
    expect(rule(".dict-hotkey__problem")).not.toContain("position");
    expect(rule(".dict-hotkey")).toContain("flex-wrap: wrap");
  });

  it("sizes the three history buttons to their content, not to a fixed width", () => {
    expect(css).not.toContain(".dict-hist__acts .lm-btn--icon");
    expect(rule(".dict-hist__acts")).not.toContain("inline-size");
  });

  it("positions the hidden status text against its own row of buttons", () => {
    expect(rule(".dict-hist__acts")).toContain("position: relative");
    expect(rule(".dict-hist__sr")).toContain("position: absolute");
  });
});

describe("the dictation pill and Reduce motion", () => {
  const hud = readFileSync(new URL("./hud.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("stops the level-bar transition and the spinner when the system asks for reduced motion", () => {
    expect(hud).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.hud__bars i \{\s*transition: none;\s*\}\s*\.hud__wave i \{\s*animation: none;\s*\}\s*\.hud \.lm-spin \{\s*animation: none;/);
    expect(hud).toContain('.hud[data-reduce-motion="1"] .hud__bars i'); // Settings > Reduce motion forces the same rules
  });
});

describe("the dictation pill window", () => {
  it("keeps a long pill inside its window, so a long translation is cut with an ellipsis instead of losing its button", () => {
    const page = readFileSync(new URL("./hud-page.css", import.meta.url), "utf8");
    expect(page).toContain("grid-template-columns: minmax(0, 1fr)");
  });
});
