import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vite-plus/test";
import { FLOAT_PAD } from "../src/float";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/styles.css"), "utf8");
const rule = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));

describe("Float v2", () => {
  test("--float-pad equals FLOAT_PAD", () => {
    expect(css).toContain(`--float-pad: ${FLOAT_PAD}px;`);
  });
  test("tokens", () => {
    for (const t of [
      "--float-ring: var(--stroke-control)",
      "--float-shadow: 0 2px 6px rgb(0 0 0 / 0.06)",
      "--float-bar-h: 32px",
      "--float-player-h: 40px",
      "--float-radius: 8px",
      "--float-radius-card: 12px",
      "--float-icon: 24px",
      "--float-icon-radius: 6px",
    ])
      expect(css).toContain(t);
  });
  test("surface has a real 1 px border and the single shadow", () => {
    const r = rule(".lm-float");
    expect(r).toContain("border: 1px solid var(--float-ring)");
    expect(r).toContain("box-shadow: var(--float-shadow)");
  });
  test("toast and banner no longer carry a fixed width, a capsule radius or a popover ring shadow", () => {
    const toast = rule(".lm-toast");
    expect(toast).not.toContain("356px");
    expect(toast).toContain("max-width: calc(100vw - 16px)");
    expect(toast).toContain("min-height: var(--float-bar-h)");
    expect(toast).toContain("height: auto");
    expect(rule(".lm-banner")).toContain("border: 1px solid var(--tint-sky-line)"); // the banner is a tinted card now, not a borderless bar
    expect(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/react/display.tsx"), "utf8")).toContain("lm-float lm-float--card lm-banner");
  });
  test("xs buttons in a float are r6; contrast mode overrides the ring", () => {
    expect(rule(".lm-float .lm-btn--xs")).toContain("border-radius: var(--float-icon-radius)");
    expect(css.slice(css.indexOf("prefers-contrast: more"))).toContain("--float-ring: var(--text-secondary)");
  });
});
