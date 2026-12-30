// Runs only the tests a change can affect: `vp test related` for unit tests, plus end-to-end files picked from MAP.
// Usage: pnpm test:changed [commit] [--list]   (default commit: HEAD, with uncommitted files; --list prints the choice and runs nothing; --files=a,b names the changes instead of git)
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const D = "apps/desktop/";
const T = D + "tests/";
const BASIC = [T + "smoke.test.ts", T + "shell.test.ts"];

// Source folder (prefix from the repo root) -> end-to-end files. First matching rows all apply; a desktop file that matches none selects BASIC.
// dictation-os.test.ts is left out on purpose: it takes the real keyboard and foreground, run it by hand.
export const MAP = [
  [
    [D + "src/main/dictation/", "packages/dictation/"],
    ["dictation-output", "dictation-shortcuts", "dictation-mic-owner"],
  ],
  [[D + "src/main/reader/", D + "src/renderer/features/reader/", "packages/player/"], ["reader"]],
  [
    [D + "src/main/transcripts/", D + "src/renderer/features/transcripts/", "packages/transcripts/"],
    ["transcripts", "utility-host"],
  ],
  [[D + "src/main/speech-models/", D + "src/renderer/features/wizard/", "packages/engine/"], ["engines"]],
  [[D + "src/main/automation/", "packages/server/", "packages/protocol/"], ["automation"]],
  [[D + "src/main/system/", D + "src/main/library/", D + "src/main/export/"], ["system"]],
  [[D + "src/renderer/features/settings/"], ["settings-pages", "surface-settings", "settings-registry"]],
  [[D + "src/renderer/features/vocab"], ["vocab-modes"]],
  [
    [D + "src/renderer/", "packages/ui/"],
    ["screens", "spacing"],
  ],
].map(([dirs, names]) => [dirs, names.map((n) => `${T}${n}.test.ts`)]);

/** End-to-end files for the changed paths; shared files (preload, main/index.ts, the harness) and unmapped desktop files select smoke plus shell. */
export function pickE2e(files) {
  const picked = new Set();
  for (const f of files) {
    if (f.startsWith(T) && f.endsWith(".test.ts")) picked.add(f); // a changed e2e file runs itself
    else if (f.endsWith(".md")) continue;
    else {
      const rows = MAP.filter(([dirs]) => dirs.some((d) => f.startsWith(d)));
      if (rows.length) rows.forEach(([, t]) => t.forEach((x) => picked.add(x)));
      else if (f.startsWith(D)) BASIC.forEach((x) => picked.add(x));
    }
  }
  return [...picked].sort();
}

/** Splits the file list so that each command stays under the Windows shell's line limit (8191 characters). */
export function batches(files, max = 6000) {
  const out = [];
  let size = 0;
  for (const f of files) {
    if (!out.length || size + f.length + 1 > max) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(f);
    size += f.length + 1;
  }
  return out;
}

const git = (...a) => spawnSync("git", a, { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
// Paths from the repo root, made relative to code/; staged, unstaged and untracked files all count.
const changedSince = (base) =>
  [...new Set([...git("diff", "--name-only", base, "--", ":/code"), ...git("ls-files", "--others", "--exclude-standard", "--full-name", ":/code")])].map((f) => f.replace(/^code\//, ""));

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const given = args.find((a) => a.startsWith("--files="));
  const files = given ? given.slice(8).split(",") : changedSince(args.find((a) => !a.startsWith("--")) ?? "HEAD");
  const e2e = pickE2e(files);
  // A deleted file has no importers left to follow.
  const unit = files.filter((f) => /\.(tsx?|mjs|json)$/.test(f) && !f.startsWith(T) && !f.includes("/e2e/") && (given || existsSync(f)));
  console.log(`changed: ${files.length} files\nunit (vp test related): ${unit.length ? unit.join(" ") : "none"}\nend-to-end: ${e2e.length ? "\n  " + e2e.join("\n  ") : "none"}`);
  if (args.includes("--list")) process.exit(0);
  const run = (a, cwd = ".") => spawnSync("pnpm", ["exec", "vp", ...a], { stdio: "inherit", shell: true, cwd }).status ?? 1;
  let status = 0;
  for (const part of batches(unit)) status ||= run(["test", "related", "--run", "--passWithNoTests", "--project", "main", ...part]);
  // Electron files run one at a time, from the desktop folder.
  for (const f of e2e) status ||= run(["test", "run", f.slice(D.length)], D);
  process.exit(status);
}
