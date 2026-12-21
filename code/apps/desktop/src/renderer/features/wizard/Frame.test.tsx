import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { Frame } from "./Frame";

const css = readFileSync(new URL("../../setup.css", import.meta.url), "utf8");

describe("setup header", () => {
  it("renders title, three chips with labels in their own span, and no extra header children", () => {
    const h = renderToStaticMarkup(<Frame at={1} title="T" sub="S" foot={null} />);
    expect(h).toContain("sk-setup__title-text");
    expect(h.match(/sk-chip__label/g)).toHaveLength(3);
    expect(h).toContain('aria-current="step"');
  });

  it("puts the steps in the page column above the hero, not in the 32 px title bar", () => {
    const h = renderToStaticMarkup(<Frame at={1} title="T" sub="S" foot={null} />);
    expect(h.indexOf('class="sk-chips"')).toBeGreaterThan(h.indexOf('class="sk-setup__col"'));
    expect(h.indexOf('class="sk-chips"')).toBeLessThan(h.indexOf('class="sk-hero"'));
    expect(css).toContain("grid-template-rows: 32px 1fr 64px");
    expect(css).toContain("padding-top: clamp(24px, 6vh, 96px)");
    expect(css).toContain("margin-block-end: 40px; /* + the column's 16 px gap = 56 px to the hero */");
  });

  it("is a white title bar with no divider, 14 px chips, and drags the window", () => {
    expect(css).not.toMatch(/\.sk-setup__head \{[^}]*border-bottom/);
    expect(css).toMatch(/\.sk-chip \{[^}]*padding: 6px 10px;[^}]*border-radius: 10px;[^}]*font-size: 14px/);
    expect(css).toMatch(/\.sk-setup__head \{[^}]*-webkit-app-region: drag/);
  });

  it("truncates the title first, then drops inactive step labels, and reserves the traffic lights on macOS", () => {
    expect(css).toContain("text-overflow: ellipsis");
    expect(css).toMatch(/@container \(max-width: 30em\)[\s\S]*\.sk-chip:not\(\.is-active\) \.sk-chip__label/);
    expect(css).toMatch(/html\[data-platform="darwin"\] \.sk-setup__head \{\s*--cap-l: 78px;/);
  });
});
