import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const files = [
  "../../../../packages/ui/src/styles.css",
  "../../../extension/src/styles/compose.css",
  "./setup.css",
  "./settings.css",
  "./features/about/about.css",
  "./features/dictation/dictation-page.css",
  "./features/tray-panel/tray-panel.css",
];
const TINT = /background(?:-color)?:\s*var\(--(?:tint-blue|chip-(?:blue|green|orange|red))\)/;
const rules = files.flatMap((f) => {
  const css = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ f, sel: m[1]!.trim(), body: m[2]! }));
});

describe("tinted containers", () => {
  const tinted = rules.filter((r) => TINT.test(r.body) && /(banner|hero|status|note)/.test(r.sel));
  it("finds the banner, hero, status and note rules", () => expect(tinted.length).toBeGreaterThan(8));
  it("have no shadow and, when bordered, a --tint-*-line border", () => {
    for (const r of tinted) {
      expect(r.body, r.sel).not.toMatch(/box-shadow:\s*(?!\s|none)/);
      const border = r.body.match(/border(?:-color)?:[^;]*/)?.[0];
      if (border) expect(border, r.sel).toMatch(/--tint-[a-z]+-line|transparent/);
    }
  });
});
