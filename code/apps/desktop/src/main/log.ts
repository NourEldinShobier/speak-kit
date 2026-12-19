import log from "electron-log/main";
import { renameSync } from "node:fs";
import { chmod, mkdir, readdir, stat, unlink } from "node:fs/promises";
import { ignore } from "../shared/ignore";
import { buildRecord, errOf, EVENT_MARK, isEventPayload, legacyText, redact, redactValue, type EventPayload, type LogProc, type LogRecord } from "../shared/log-record";
import { archiveMain, createRunWriter, pruneRuns, runFileName } from "./log-files";
import path from "node:path";

const MAX_LOG_BYTES = 1024 * 1024;

interface LogMessage {
  date: Date;
  level: string;
  data: unknown[];
}

/** Secrets and user content are blanked by shared/log-record.ts (patterns for keys, tokens and headers; field names for text, transcripts, prompts). */
export { redact, redactValue };

let currentRun: string | undefined;

/** The record a message becomes: a structured event (see logEvent) keeps its fields, a plain `log.info("text")` becomes `log.line` with the text in `ctx.msg`. */
export function toRecord({ date, level, data }: LogMessage): LogRecord {
  const base = { run: currentRun, pid: process.pid };
  const first = data[0];
  if (isEventPayload(first)) return buildRecord({ ts: date, level, proc: first.proc, evt: first.evt, err: first.err, ctx: { ...base, ...first.ctx } });
  const thrown = data.find((d) => d instanceof Error);
  return buildRecord({ ts: date, level, proc: "main", evt: "log.line", err: thrown === undefined ? undefined : errOf(thrown), ctx: { ...base, msg: legacyText(data) } });
}

const plain = (_key: string, v: unknown) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v);

/** One JSON object per line: time, level, process, event name, error and small context; secrets are blanked once more over the whole line. */
export const jsonLine = (message: LogMessage): string => redact(JSON.stringify(toRecord(message)));

/** A structured event: `logEvent("warn", "engine.load", { err, ctx: { model } })`; `proc` is "main" unless given. `evt` is a stable dotted name; `ctx` keeps small scalars only. */
export function logEvent(level: "error" | "warn" | "info" | "debug", evt: string, o: { proc?: LogProc; err?: unknown; ctx?: Record<string, unknown> } = {}): void {
  log[level]({ [EVENT_MARK]: true, proc: o.proc ?? "main", evt, err: o.err === undefined ? undefined : errOf(o.err), ctx: o.ctx } satisfies EventPayload);
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Log files older than this are removed at start. */
export const LOG_MAX_AGE_MS = 14 * DAY_MS;
/** The same line within this time of its last appearance is counted, not written again. */
export const REPEAT_WINDOW_MS = 60_000;

const keyOf = ({ level, data }: LogMessage): string => `${level}:${JSON.stringify(data, plain)}`;

/**
 * One line per repeated fault: a line identical to the one just before it (same level, same values) inside the window is dropped and counted. The next
 * line that is written, different or the same after the window, ends with a note saying how many were left out. Keeps a fault that fires every few
 * milliseconds from filling the file.
 */
export function createRepeatFilter(now: () => number = Date.now, windowMs = REPEAT_WINDOW_MS) {
  let last: { key: string; at: number; skipped: number } | undefined;
  return <T extends LogMessage>(message: T): T | undefined => {
    const key = keyOf(message);
    const at = now();
    if (last && last.key === key && at - last.at < windowMs) {
      last.skipped++;
      return undefined;
    }
    const skipped = last?.skipped ?? 0;
    last = { key, at, skipped: 0 };
    return skipped > 0 ? { ...message, data: [...message.data, `${skipped} identical lines before this one were left out`] } : message;
  };
}

/** Log files (`.log`, `.ndjson`) in the folder that are older than `maxAgeMs`. */
export function staleLogs(files: readonly { name: string; modified: number }[], now: number, maxAgeMs = LOG_MAX_AGE_MS): string[] {
  return files.filter((f) => /\.(log|ndjson)$/.test(f.name) && now - f.modified > maxAgeMs).map((f) => f.name);
}

/** Makes the log folder and its files readable by the owner only (on Windows the folder inherits the user's own profile permissions), removes old files and keeps the run files under the disk cap. `keep` is the run file being written. Never throws. */
export async function tidyLogs(dir: string, now = Date.now(), keep = ""): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
    await chmod(dir, 0o700).catch(ignore);
    const all = await Promise.all(
      (await readdir(dir)).map(async (name) => {
        const s = await stat(path.join(dir, name));
        return { name, modified: s.mtimeMs, size: s.size };
      }),
    );
    const old = new Set(staleLogs(all, now).filter((n) => n !== keep));
    const left = all.filter((f) => !old.has(f.name));
    const drop = new Set([...old, ...pruneRuns(left, keep)]);
    for (const name of drop) await unlink(path.join(dir, name)).catch(ignore); // a file another program holds open stays; the next start tries again
    for (const f of all) if (!drop.has(f.name) && /\.(log|ndjson)$/.test(f.name)) await chmod(path.join(dir, f.name), 0o600).catch(ignore);
  } catch {
    // a log folder that cannot be tidied must not stop the app
  }
}

/** The correlation id of this run: SPEAKKIT_RUN_ID (set by `pnpm dev`, one per dev session) or the start time. */
export const currentRunId = (): string | undefined => currentRun;

// The logger's own sink for its own faults: there is no logger to report to when the log file itself fails.
const say = (line: string) => void process.stderr.write(line);

/**
 * Main-process log. Two files in `<userData>/logs`: `main.log` (JSON lines, rotated to main.old.log past 1 MB, what an installed build and the in-app live log read)
 * and `run-<id>.ndjson` (this run only, what `pnpm logs` reads; the newest 20 files and 20 MB are kept). Uncaught errors are written too.
 */
export function initLog(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const dir = path.join(dataDir, "logs");
  const runFile = runFileName(env.SPEAKKIT_RUN_ID, new Date());
  currentRun = runFile.slice("run-".length, -".ndjson".length);
  log.transports.file.resolvePathFn = () => path.join(dir, "main.log");
  log.transports.file.format = ({ message }) => [jsonLine(message)];
  log.transports.file.maxSize = MAX_LOG_BYTES;
  log.transports.file.archiveLogFn = (file) => archiveMain(file, MAX_LOG_BYTES, { rename: renameSync, say });
  log.transports.console.level = env.SPEAKKIT_USER_DATA ? "warn" : "info";
  log.hooks.push((message) => ({ ...message, data: message.data.map((d) => redactValue(d)) })); // before every transport, the console included
  // The files only: the console shows every line, the files count a fault that repeats.
  const repeats = createRepeatFilter();
  log.hooks.push((message, transport) => (transport === log.transports.file ? (repeats(message) ?? false) : message));
  const run = createRunWriter(path.join(dir, runFile), say);
  log.hooks.push((message, transport) => (transport === log.transports.file && run.write(jsonLine(message)), message)); // once per kept line
  void tidyLogs(dir, Date.now(), runFile);
  // The handlers for uncaughtException and unhandledRejection are electron-log's; they write the named events instead of its own text lines.
  log.errorHandler.startCatching({
    showDialog: false,
    onError: ({ error, errorName, processType }) => {
      logEvent("error", errorName.includes("rejection") ? "unhandled.rejection" : "proc.crash", { err: error, ctx: { process: processType } });
      return false;
    },
  });
  return log;
}
