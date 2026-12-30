import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite-plus";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "../../../packages/ui/src");

/** Sections of the kit stylesheet (the `/* ---------- name ... ---------- *\/` markers) the in-page UI uses. Everything else stays out of content.js. */
export const CONTENT_SECTIONS = [
  "tokens",
  "radii",
  "icons",
  "state motion and focus",
  "button",
  "text input",
  "switch",
  "kbd, avatar, favicon",
  "menu",
  "segmented",
  "toast / banner / tooltip",
  "loading",
  "slider",
  "modal / popover",
  "brand mark",
  "reduced motion",
];

/** Kit sections no extension page renders; they are cut from the pages' stylesheet (size budget). */
export const PAGE_UNUSED = ["checkbox", "tabs", "composer", "source card", "toast card"];

export function pageCss(): Plugin {
  return {
    name: "speakkit-page-css",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0]!.replaceAll("\\", "/").endsWith("packages/ui/src/styles.css")) return undefined;
      const parts = code.split(/(?=\/\* ---------- )/);
      return { code: parts.filter((p) => !PAGE_UNUSED.some((n) => p.startsWith(`/* ---------- ${n}`))).join(""), map: null };
    },
  };
}

/** Splits the kit stylesheet by section marker and keeps `names`; strips comments and collapses whitespace. */
export function kitSubset(css: string, names: string[] = CONTENT_SECTIONS): string {
  const parts = css.split(/(?=\/\* ---------- )/);
  const keep = parts.filter((p) => {
    const m = /^\/\* ---------- ([^\n]*?) ?(?:[.(:]|---------- \*\/)/.exec(p) ?? /^\/\* ---------- ([^\n]*?) ----------/.exec(p);
    const title = (m?.[1] ?? "").toLowerCase();
    return names.some((n) => title.startsWith(n.toLowerCase()));
  });
  return minifyCss(keep.join("\n"));
}

export function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};:,>])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();
}

/** Icon names found as quoted strings in the given sources and present in the kit's icon table. */
export function usedIcons(sources: string[], all: string[]): Set<string> {
  const set = new Set<string>();
  const known = new Set(all);
  for (const src of sources) for (const m of src.matchAll(/["'`]([a-z][a-z0-9-]*)["'`]/g)) if (known.has(m[1]!)) set.add(m[1]!);
  return set;
}

/**
 * Content-script build helper: `virtual:kit-content-css` is the subset of the kit stylesheet the in-page UI needs, and
 * `icon-data.ts` is cut to the icons that are referenced from the extension and the kit's vanilla builders.
 */
export function contentAssets(srcFiles: () => string[]): Plugin {
  return {
    name: "speakkit-content-assets",
    enforce: "pre",
    resolveId(id) {
      if (id === "virtual:kit-content-css") return "\0kit-content-css";
      return undefined;
    },
    load(id) {
      if (id === "\0kit-content-css") {
        const css = kitSubset(readFileSync(resolve(ui, "styles.css"), "utf8"));
        return `export default ${JSON.stringify(css)};`;
      }
      return undefined;
    },
    transform(code, id) {
      if (!id.replaceAll("\\", "/").endsWith("packages/ui/src/icon-data.ts")) return undefined;
      const names = [...code.matchAll(/^ {2}"([a-z0-9-]+)":/gm)].map((m) => m[1]!);
      const sources = [...srcFiles(), resolve(ui, "vanilla.ts"), ...listSources(resolve(ui, "react"))].map((f) => readFileSync(f, "utf8"));
      const used = usedIcons(sources, names);
      // A long entry is wrapped onto indented lines, which belong to the entry above them.
      let keep = true;
      const kept = code
        .split("\n")
        .filter((line) => {
          const m = /^ {2}"([a-z0-9-]+)":/.exec(line);
          if (m) return (keep = used.has(m[1]!));
          if (!/^ {4}/.test(line)) keep = true;
          return keep;
        })
        .join("\n");
      return { code: kept, map: null };
    },
  };
}

/** Non-test .ts/.tsx files below `dir`. */
export function listSources(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = resolve(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.|\.d\.ts$/.test(e.name)) out.push(p);
    }
  };
  walk(dir);
  return out;
}
