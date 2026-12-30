import type { App, WebContents } from "electron";
import { logEvent } from "./log";
import { rendererLog } from "./renderer-log";

/** The address of a page without its query or hash: where a window was, never what it was showing. */
export const originOf = (url: string): string => {
  try {
    const u = new URL(url);
    return u.protocol === "file:" ? u.pathname.split("/").pop() || "file" : `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return "";
  }
};

type Emit = typeof logEvent;

/**
 * Writes what the app does not report by itself. uncaughtException and unhandledRejection are caught by electron-log (log.ts); the rest is here:
 * render and child processes that die (the GPU runs inside the main process, see index.ts), windows that stop answering, and every window's console.
 * crashReporter is not used anywhere, so no crash dump is made or uploaded.
 */
export function watchCrashes(app: Pick<App, "on">, emit: Emit = logEvent): void {
  app.on("render-process-gone", (_e, wc, d) => emit("error", "renderer.gone", { ctx: { reason: d.reason, exitCode: d.exitCode, page: originOf(wc.getURL()) } }));
  app.on("child-process-gone", (_e, d) => emit("error", "child.gone", { ctx: { type: d.type, reason: d.reason, exitCode: d.exitCode, name: d.name ?? d.serviceName } }));
  app.on("web-contents-created", (_e, wc: WebContents) => {
    wc.on("unresponsive", () => emit("warn", "window.unresponsive", { ctx: { page: originOf(wc.getURL()) } }));
    wc.on("responsive", () => emit("info", "window.responsive", { ctx: { page: originOf(wc.getURL()) } }));
    wc.on("console-message", (details) => rendererLog.console(details));
  });
}
