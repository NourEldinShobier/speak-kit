import { ignore } from "../shared/ignore";
import { capText, createRateLimiter, RENDERER_LOG_MAX, type RendererLogEntry } from "../shared/log-record";

/** The one call of `window.speakkit` this file uses. */
interface LogApi {
  logEvent?(entry: RendererLogEntry): Promise<void>;
}

const limiter = createRateLimiter(20, 1000);

/** Sends one entry to main, which writes it to the log. Never throws: reporting a fault must not cause one. Over 20 a second the rest are dropped here. */
export function report(kind: RendererLogEntry["kind"], error: unknown, o: { source?: string | undefined; api?: LogApi | undefined } = {}): void {
  const api = "api" in o ? o.api : (window as { speakkit?: LogApi }).speakkit;
  const source = o.source;
  if (!api?.logEvent || !limiter.take().ok) return;
  const e = error instanceof Error ? error : undefined;
  const entry: RendererLogEntry = {
    kind,
    message: capText(e ? e.message : String(error), RENDERER_LOG_MAX),
    ...(e?.stack ? { stack: capText(e.stack, RENDERER_LOG_MAX) } : {}),
    ...(source ? { source: capText(source, 200) } : {}),
  };
  void api.logEvent(entry).catch(ignore);
}

/** window.onerror and unhandledrejection of this window go to the log. Call once, at the start of a window's script. */
export function installLogForwarding(win: Pick<Window, "addEventListener"> = window): void {
  win.addEventListener("error", (e) => report("error", e.error ?? e.message, { source: e.filename ? `${e.filename.split(/[\\/]/).pop()}:${e.lineno}` : undefined }));
  win.addEventListener("unhandledrejection", (e) => report("rejection", e.reason));
}

/** For ErrorBoundary's `onError`. */
export const reportBoundary = (error: Error): void => report("boundary", error);
