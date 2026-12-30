import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const DIRS = ["apps/desktop/src", "apps/extension/src", "packages/ui/src"];
// Not action icons: step/checkbox/menu marks, status, chevrons, badge glyphs, spinners.
const KEEP = /name=\{?"?(check|minus|circle-check|chevron-[a-z]+|info-circle|alert-triangle)|icon === "loader-2"|<Spinner|name=\{icon\}|Icon name=\{open|<Icon name=\{idx/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n === "dist") return [];
    if (statSync(p).isDirectory()) return files(p);
    return n.endsWith(".tsx") && !/\.test\./.test(n) ? [p] : [];
  });
}
// IconButton itself and the round Composer (36 px, 16 px glyphs) are the allowed raw ones.
const RAW_OK = /react[\\/](controls|settings)\.tsx$/;
const all = DIRS.flatMap((d) => files(join(ROOT, d)));

describe("icon rules", () => {
  it("has no raw icon-only button; use IconButton", () => {
    const bad = all.filter((f) => !RAW_OK.test(f) && /<button[^>]*lm-btn--icon/.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));
    expect(bad).toEqual([]);
  });

  it("has no action Icon under 16 px", () => {
    const bad: string[] = [];
    for (const f of all) {
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          const m = /<Icon [^>]*size=\{(\d+)\}/.exec(line);
          if (m && Number(m[1]) < 16 && !KEEP.test(line) && !/lm-icon-small/.test(line)) bad.push(`${relative(ROOT, f)}:${i + 1}`);
        });
    }
    expect(bad).toEqual([]);
  });
});
