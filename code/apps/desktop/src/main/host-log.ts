import { capText, createRateLimiter, RENDERER_LOG_MAX } from "../shared/log-record";
import { logEvent } from "./log";

/** Cuts a stream into lines; a line longer than the cap is passed on as it is so a stream without line breaks cannot grow without end. */
export function lineSplitter(onLine: (line: string) => void) {
  let rest = "";
  return {
    push(chunk: Buffer | string) {
      const parts = (rest + chunk.toString()).split(/\r?\n/);
      rest = parts.pop() ?? "";
      if (rest.length > RENDERER_LOG_MAX) {
        onLine(rest);
        rest = "";
      }
      for (const l of parts) if (l) onLine(l);
    },
    end() {
      if (rest) onLine(rest);
      rest = "";
    },
  };
}

/** The part of an Electron utility process that is read here. */
export interface HostChild {
  readonly pid: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  once(ev: "exit", cb: (code: number) => void): unknown;
}

/** The model host's output and its exit go through the app's log as process "host": stderr as `host.stderr` (warn), stdout as `host.stdout` (info), at most 50 lines a second. */
export function pipeHostLogs(child: HostChild, emit: typeof logEvent = logEvent, limiter = createRateLimiter(50, 1000)): void {
  const pass = () => {
    const t = limiter.take();
    if (t.dropped) emit("warn", "log.dropped", { proc: "host", ctx: { dropped: t.dropped } });
    return t.ok;
  };
  const watch = (stream: NodeJS.ReadableStream | null, level: "info" | "warn", evt: string) => {
    if (!stream) return;
    const lines = lineSplitter(
      (line) =>
        pass() &&
        emit(
          level,
          evt,
          level === "warn" ? { proc: "host", err: { name: "HostStderr", message: line }, ctx: { pid: child.pid } } : { proc: "host", ctx: { line: capText(line, RENDERER_LOG_MAX), pid: child.pid } },
        ),
    );
    stream.on("data", (c) => lines.push(c as Buffer));
    stream.on("end", () => lines.end());
  };
  watch(child.stdout, "info", "host.stdout");
  watch(child.stderr, "warn", "host.stderr");
  child.once("exit", (code) => emit(code === 0 ? "info" : "warn", "host.exit", { proc: "host", ctx: { code, pid: child.pid } }));
}
