import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const FILES = [
  "packages/ui/src/styles.css",
  "apps/desktop/src/renderer/setup.css",
  "apps/desktop/src/renderer/settings.css",
  "apps/desktop/src/renderer/features/about/about.css",
  "apps/desktop/src/renderer/features/tray-panel/tray-panel.css",
  "apps/desktop/src/renderer/features/dictation/dictation-page.css",
];
// Tinted containers: the selector is the whole rule head, the declarations are matched in that rule only.
const TINTED = /^(\.lm-banner(--warning|--error)?|\.sk-hero|\.sk-note--(green|blue)|\.sk-about-hero--(blue|green|red)|\.tp-status--(green|blue)|\.dp-status\[data-on\])$/;

describe("tinted containers", () => {
  const rules = FILES.flatMap((f) => [...read(f).matchAll(/(^|\n)([^{}\n@][^{}]*)\{([^{}]*)\}/g)].map((m) => ({ file: f, sel: m[2]!.trim(), body: m[3]! })));
  const tinted = rules.filter((r) => TINTED.test(r.sel));

  it("finds the rules", () => expect(tinted.length).toBeGreaterThanOrEqual(10));
  it("have no box-shadow", () => {
    for (const r of tinted) expect(r.body, `${r.file} ${r.sel}`).not.toMatch(/box-shadow\s*:(?!\s*none)/);
  });
  it("use a tint outline token, never a grey border", () => {
    for (const r of tinted) {
      const b = r.body.match(/border(-color)?\s*:[^;]*/g) ?? [];
      for (const d of b) expect(d, `${r.file} ${r.sel}`).toMatch(/--tint-[a-z]+-line|transparent/);
    }
  });
  it("define the outline tokens once", () => {
    const ui = read("packages/ui/src/styles.css");
    for (const t of ["blue", "sky", "green", "orange", "red"]) expect(ui).toMatch(new RegExp(`--tint-${t}-line: #[0-9a-f]{6}`));
  });
});
