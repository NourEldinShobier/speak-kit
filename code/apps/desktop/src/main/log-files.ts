import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

/** Run files kept in the log folder, and their total size. The oldest go first. */
export const MAX_RUN_FILES = 20;
export const MAX_RUN_BYTES = 20 * 1024 * 1024;
/** One run file stops growing here (a fault loop must not fill the disk); the line `log.truncated` says so. */
export const MAX_RUN_FILE_BYTES = 5 * 1024 * 1024;

/** `run-<id>.ndjson`: the id is SPEAKKIT_RUN_ID (set by `pnpm dev`) or the start time, made safe for a file name. */
export function runFileName(id: string | undefined, start: Date): string {
  const safe = (id ?? "").replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 64);
  return `run-${safe || start.toISOString().replace(/[:.]/g, "-")}.ndjson`;
}

export interface LogFile {
  name: string;
  size: number;
  modified: number;
}

/** Run files to delete so that at most `maxFiles` and `maxBytes` remain, newest kept first; `keep` (the file being written) is never listed. */
export function pruneRuns(files: readonly LogFile[], keep: string, { maxFiles = MAX_RUN_FILES, maxBytes = MAX_RUN_BYTES } = {}): string[] {
  const runs = files.filter((f) => /^run-.*\.ndjson$/.test(f.name)).sort((a, b) => b.modified - a.modified || (a.name < b.name ? 1 : -1));
  const drop: string[] = [];
  let bytes = 0;
  runs.forEach((f, i) => {
    bytes += f.size;
    if (f.name !== keep && (i >= maxFiles || bytes > maxBytes)) drop.push(f.name);
  });
  return drop;
}

/** The error code of a failed file call, or "unknown". Windows reports a file another program holds open as EBUSY, EPERM or EACCES. */
export const fsCode = (e: unknown): string => (e instanceof Error && typeof (e as NodeJS.ErrnoException).code === "string" ? (e as NodeJS.ErrnoException).code! : "unknown");
export const LOCKED = new Set(["EBUSY", "EPERM", "EACCES"]);

interface Rotatable {
  toString(): string;
  /** electron-log's LogFile has it, its typings omit it. */
  crop?(bytes: number): void;
}
interface RotateDeps {
  rename(from: string, to: string): void;
  say(line: string): void;
}

/**
 * Moves a full main.log to main.old.log. When that fails (Windows keeps a file another program has open) the log is cut down to its newest part instead,
 * so it never grows past the limit and logging goes on; one line says why.
 */
export function archiveMain(file: Rotatable, maxSize: number, d: RotateDeps): void {
  const from = file.toString();
  const { dir, name, ext } = path.parse(from);
  try {
    d.rename(from, path.join(dir, `${name}.old${ext}`));
  } catch (e) {
    const code = fsCode(e);
    d.say(`[log] could not rotate ${name}${ext} (${LOCKED.has(code) ? `${code}: the file is in use` : code}), cut it down instead\n`);
    file.crop?.(Math.min(Math.round(maxSize / 4), 256 * 1024));
  }
}

/** Appends lines to one run file, in order. A write that fails (file locked) is reported once, then lines are dropped until one write succeeds again. */
export function createRunWriter(file: string, say: (line: string) => void, maxBytes = MAX_RUN_FILE_BYTES) {
  let chain: Promise<void> = Promise.resolve();
  let written = 0;
  let failing = false;
  let full = false;
  const append = (text: string) =>
    (chain = chain.then(async () => {
      try {
        await mkdir(path.dirname(file), { recursive: true });
        await appendFile(file, text, { mode: 0o600 });
        failing = false;
      } catch (e) {
        if (!failing) say(`[log] cannot write ${path.basename(file)} (${fsCode(e)}), lines are dropped until it works\n`);
        failing = true;
      }
    }));
  return {
    file,
    write(line: string) {
      if (full) return;
      written += line.length + 1;
      if (written > maxBytes) {
        full = true;
        append(`${JSON.stringify({ ts: new Date().toISOString(), level: "warn", proc: "main", evt: "log.truncated", ctx: { maxBytes } })}\n`);
        return;
      }
      append(`${line}\n`);
    },
    /** Resolves when every line written so far is on disk (tests, quit). */
    flush: () => chain,
  };
}
