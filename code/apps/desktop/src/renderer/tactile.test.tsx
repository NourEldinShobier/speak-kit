import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { appState } from "./app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

// The test calls the component as a function, outside a render, so the language hook answers in English.
vi.mock("./i18n", async (original) => {
  const m = await original<typeof import("./i18n")>();
  return { ...m, useT: () => m.ENGLISH };
});

import { QuitDialog } from "./QuitDialog";

const here = dirname(fileURLToPath(import.meta.url));
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return cssFiles(join(dir, e.name));
    return e.name.endsWith(".css") ? [join(dir, e.name)] : [];
  });

const noop = () => {};

describe("Quit dialog (K13)", () => {
  const footer = () => {
    const modal = QuitDialog({ s: appState(), open: true, playing: false, recording: false, onClose: noop }) as ReactElement<{ footer: ReactNode }>;
    return (modal.props.footer as ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>).props.children;
  };

  it("'Keep working' is the primary button and takes the initial focus (data-autofocus), the safe action", () => {
    const [, keep] = footer();
    expect(isValidElement(keep)).toBe(true);
    expect([keep!.props["variant"], keep!.props["data-autofocus"], keep!.props.children]).toEqual(["primary", true, "Keep working"]);
  });

  it("'Quit' comes first and is the plain neutral button", () => {
    const [quit] = footer();
    expect([quit!.props["variant"], quit!.props["data-autofocus"], quit!.props.children]).toEqual([undefined, undefined, "Quit"]);
  });
});

/** Every :hover selector must sit inside a (hover: hover) and (pointer: fine) block; forced .is-hover selectors stay outside. */
function bareHover(text: string): string[] {
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: string[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < stripped.length; i++) {
    const c = stripped[i];
    if (c === "{") {
      const prelude = stripped.slice(start, i).trim();
      if (!prelude.startsWith("@") && prelude.includes(":hover") && !stack.some((p) => /hover:\s*hover/.test(p) && /pointer:\s*fine/.test(p))) out.push(prelude);
      stack.push(prelude);
      start = i + 1;
    } else if (c === "}") {
      stack.pop();
      start = i + 1;
    } else if (c === ";") start = i + 1;
  }
  return out;
}

describe("tactile CSS", () => {
  it("no desktop stylesheet has a :hover rule outside the fine-pointer media query", () => {
    for (const f of cssFiles(here)) expect(bareHover(readFileSync(f, "utf8")), f).toEqual([]);
  });

  it("the scanner flags a bare :hover rule", () => {
    expect(bareHover(".a:hover { color: red; }")).toEqual([".a:hover"]);
    expect(bareHover("@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } }")).toEqual([]);
  });
});
