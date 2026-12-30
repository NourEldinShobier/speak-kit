import { DesktopFault, type DesktopError } from "./errors";

/** The process a log line comes from. */
export const LOG_PROCS = ["main", "renderer", "preload", "host", "server"] as const;
export type LogProc = (typeof LOG_PROCS)[number];

export type LogErr = DesktopError | { name: string; message: string; stack?: string };
export type LogScalar = string | number | boolean | null;

/** One line of a run file (`logs/run-<id>.ndjson`) and of main.log. */
export interface LogRecord {
  ts: string;
  level: string;
  proc: LogProc;
  /** Stable dotted event name: `app.start`, `engine.load`, `ipc.error`. */
  evt: string;
  err?: LogErr;
  /** Correlation id (`run`) plus small scalars only. */
  ctx?: Record<string, LogScalar>;
}

const MESSAGE_MAX = 2048;
const STACK_MAX = 4096;
const CTX_VALUE_MAX = 200;
const CTX_KEYS_MAX = 12;
const DEPTH_MAX = 6;
const EVT = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
const CTX_KEY = /^[A-Za-z_][\w.]{0,39}$/;
/** Fields that hold what the user said, wrote or was sent: never logged, whatever the value looks like. */
const CONTENT_KEY = /^(text|transcript|prompt|content|authorization|token|api[-_]?key|secret|password|cookie)$/i;

/** OpenAI secret keys (sk-...), Realtime client secrets (ek_...), Google keys (AIza..., and AQ. for the newer ones) and the pairing token (64 hex characters). */
const KEY = /(?:sk-[A-Za-z0-9_-]{8,}|ek_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{20,}|\bAQ\.[A-Za-z0-9_-]{20,}|\b[a-f0-9]{40,}\b)/gi;
/** `Bearer <token>` wherever it sits (an Authorization header, an error message). */
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi;
/** `authorization: ...`, `"token":"..."`, `apiKey=...`, also inside JSON text that was escaped once. */
const PAIR = /((?:authorization|x-api-key|api[-_]?key|pairing[-_]?token|token|secret|password|cookie)[\\"']*\s*[:=]\s*[\\"']*)(?:(?:Bearer|Basic)\s+)?[^\s,;}&"'\\]+/gi;

export const redact = (s: string): string => s.replace(BEARER, "Bearer [redacted]").replace(PAIR, "$1[redacted]").replace(KEY, "[redacted]");

/** A logged value with secrets and user content blanked out: strings, Errors, arrays and plain objects (content fields by name, everything else by pattern). */
export function redactValue(x: unknown, depth = 0): unknown {
  if (typeof x === "string") return redact(x);
  if (x instanceof Error) {
    const e = new Error(redact(x.message));
    e.name = x.name;
    if (x.stack) e.stack = redact(x.stack);
    return e;
  }
  if (x === null || typeof x !== "object") return x;
  if (depth >= DEPTH_MAX) return "[deep]";
  if (Array.isArray(x)) return x.map((i) => redactValue(i, depth + 1));
  if (x instanceof Date) return x.toISOString();
  return Object.fromEntries(Object.entries(x).map(([k, val]) => [k, CONTENT_KEY.test(k) ? "[redacted]" : redactValue(val, depth + 1)]));
}

const cap = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}...` : s);

const isErrLike = (e: unknown): e is { name?: unknown; message: string; stack?: unknown } => !!e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string";

/** What was thrown, as a log field: a DesktopFault keeps its code and arguments, anything else its name, message and stack. */
export function errOf(e: unknown): LogErr {
  if (e instanceof DesktopFault) return redactValue(e.error) as DesktopError;
  if (isErrLike(e))
    return { name: typeof e.name === "string" ? e.name : "Error", message: cap(redact(e.message), MESSAGE_MAX), ...(typeof e.stack === "string" ? { stack: cap(redact(e.stack), STACK_MAX) } : {}) };
  return { name: "Error", message: cap(redact(typeof e === "string" ? e : (JSON.stringify(e) ?? String(e))), MESSAGE_MAX) };
}

/** Only small scalars survive: nested values, long strings, odd keys and content fields are dropped or blanked. */
export function smallCtx(ctx: Record<string, unknown> | undefined): Record<string, LogScalar> | undefined {
  if (!ctx) return undefined;
  const out: Record<string, LogScalar> = {};
  for (const [k, val] of Object.entries(ctx)) {
    if (Object.keys(out).length >= CTX_KEYS_MAX) break;
    if (!CTX_KEY.test(k)) continue;
    if (CONTENT_KEY.test(k)) out[k] = "[redacted]";
    else if (typeof val === "string") out[k] = cap(redact(val), CTX_VALUE_MAX);
    else if (typeof val === "boolean" || val === null || (typeof val === "number" && Number.isFinite(val))) out[k] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface RecordInput {
  ts: Date;
  level: string;
  proc: LogProc;
  evt: string;
  err?: LogErr | undefined;
  ctx?: Record<string, unknown> | undefined;
}

/** The record for one event. An event name that is not dotted lower case becomes `log.line` with the text kept in `ctx.msg`. */
export function buildRecord({ ts, level, proc, evt, err, ctx }: RecordInput): LogRecord {
  const ok = EVT.test(evt);
  const merged = ok ? ctx : { msg: evt, ...ctx };
  const cleanErr =
    err && ("code" in err ? (redactValue(err) as LogErr) : { ...err, message: cap(redact(err.message), MESSAGE_MAX), ...(err.stack ? { stack: cap(redact(err.stack), STACK_MAX) } : {}) });
  const c = smallCtx(merged);
  return { ts: ts.toISOString(), level, proc, evt: ok ? evt : "log.line", ...(cleanErr ? { err: cleanErr } : {}), ...(c ? { ctx: c } : {}) };
}

/** Marks the single data item of a structured event inside an electron-log message. */
export const EVENT_MARK = "__evt";
export interface EventPayload {
  [EVENT_MARK]: true;
  proc: LogProc;
  evt: string;
  err?: LogErr | undefined;
  ctx?: Record<string, unknown> | undefined;
}
export const isEventPayload = (x: unknown): x is EventPayload => !!x && typeof x === "object" && (x as Record<string, unknown>)[EVENT_MARK] === true;

/** Free text from a plain `log.info("...")` call: strings and numbers joined, other values as short JSON, an Error left to `err`. */
export function legacyText(data: readonly unknown[]): string {
  return cap(
    data
      .filter((d) => !(d instanceof Error))
      .map((d) => (typeof d === "string" ? d : (JSON.stringify(redactValue(d)) ?? String(d))))
      .join(" "),
    500,
  );
}

/** Per-window rate limiter: at most `limit` calls per `windowMs`; the ones over it are counted, and `take` reports how many were dropped when the next window opens. */
export function createRateLimiter(limit = 20, windowMs = 1000, now: () => number = Date.now) {
  let start = -Infinity;
  let used = 0;
  let dropped = 0;
  return {
    /** `ok` says whether this call may pass; `dropped` is how many were refused in the window that just ended (0 otherwise). */
    take(): { ok: boolean; dropped: number } {
      const t = now();
      let report = 0;
      if (t - start >= windowMs) {
        report = dropped;
        start = t;
        used = 0;
        dropped = 0;
      }
      if (used < limit) {
        used++;
        return { ok: true, dropped: report };
      }
      dropped++;
      return { ok: false, dropped: report };
    },
  };
}

/** What a window reports to main over IPC: an uncaught error, a promise nobody handled, or an error the React boundary caught. */
export const RENDERER_LOG_KINDS = ["error", "rejection", "boundary"] as const;
export interface RendererLogEntry {
  kind: (typeof RENDERER_LOG_KINDS)[number];
  message: string;
  stack?: string;
  /** `file:line` of the code that failed. */
  source?: string;
}
/** The longest message or stack a window may send; longer text is cut. */
export const RENDERER_LOG_MAX = 2048;
export const capText = cap;
