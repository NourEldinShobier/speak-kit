import { capText, createRateLimiter, RENDERER_LOG_MAX, type LogProc, type RendererLogEntry } from "../shared/log-record";
import { logEvent } from "./log";

const LEVELS: Record<string, "error" | "warn" | undefined> = { error: "error", warning: "warn" };
const EVT = { error: "renderer.error", rejection: "unhandled.rejection", boundary: "renderer.boundary" } as const;

/** What a window's console says, as Electron reports it (`console-message` of a WebContents). */
export interface ConsoleDetails {
  level: string;
  message: string;
  lineNumber: number;
  sourceId: string;
}

/** `file:line` without the folder or a query string, so a line says where it came from without a path from the user's computer. */
export function sourceOf(sourceId: string, line: number): string {
  const file = sourceId.split(/[?#]/)[0]!.split(/[\\/]/).pop() ?? "";
  return capText(`${file}${line ? `:${line}` : ""}`, 120);
}

/** The preload script runs in its own context but logs to the same console: its files are the only ones named preload. */
export const procOfSource = (sourceId: string): LogProc => (/[\\/]preload[\\/]/.test(sourceId) ? "preload" : "renderer");

type Emit = typeof logEvent;

/**
 * What the windows say reaches the log here: console warnings and errors (every window, the preload too) and the errors a window reports over IPC.
 * One budget for both (20 a second); lines over it are counted and the count is written as `log.dropped` when the next second opens.
 */
export function createRendererLog(emit: Emit = logEvent, limiter = createRateLimiter(20, 1000)) {
  const pass = () => {
    const t = limiter.take();
    if (t.dropped) emit("warn", "log.dropped", { proc: "renderer", ctx: { dropped: t.dropped } });
    return t.ok;
  };
  return {
    entry(e: RendererLogEntry): void {
      if (!pass()) return;
      emit("error", EVT[e.kind], { proc: "renderer", err: { name: "Error", message: e.message.slice(0, RENDERER_LOG_MAX), stack: e.stack?.slice(0, RENDERER_LOG_MAX) }, ctx: { source: e.source } });
    },
    console(d: ConsoleDetails): void {
      const level = LEVELS[d.level];
      if (!level || !pass()) return;
      emit(level, "renderer.console", {
        proc: procOfSource(d.sourceId),
        err: { name: level === "error" ? "ConsoleError" : "ConsoleWarning", message: d.message },
        ctx: { source: sourceOf(d.sourceId, d.lineNumber) },
      });
    },
  };
}

export const rendererLog = createRendererLog();
