import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vite-plus/test";
import { assertBuilt } from "./harness";

const appWith = (built: boolean) => {
  const dir = mkdtempSync(path.join(tmpdir(), "speakkit-guard-"));
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ main: "dist/main/index.js" }));
  if (built) {
    mkdirSync(path.join(dir, "dist/main"), { recursive: true });
    writeFileSync(path.join(dir, "dist/main/index.js"), "");
  }
  return dir;
};

it("throws one clear error when the main entry is missing", () => {
  const dir = appWith(false);
  expect(() => assertBuilt(dir)).toThrow(`Desktop app not built: run \`pnpm --filter ./apps/desktop build\` first (missing ${path.join(dir, "dist/main/index.js")})`);
});

it("passes when the main entry exists", () => {
  expect(() => assertBuilt(appWith(true))).not.toThrow();
});
