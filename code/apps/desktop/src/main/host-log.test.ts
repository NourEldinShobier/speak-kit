import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron-log/main", () => ({ default: {} }));
const { lineSplitter, pipeHostLogs } = await import("./host-log");
const { createRateLimiter } = await import("../shared/log-record");

describe("lineSplitter", () => {
  it("joins chunks into lines and keeps a torn line for the next chunk", () => {
    const lines: string[] = [];
    const s = lineSplitter((l) => void lines.push(l));
    s.push("one\ntw");
    s.push("o\r\n\nthree");
    expect(lines).toEqual(["one", "two"]);
    s.end();
    expect(lines).toEqual(["one", "two", "three"]);
  });
  it("passes on a very long line without a break", () => {
    const lines: string[] = [];
    lineSplitter((l) => void lines.push(l)).push("x".repeat(5000));
    expect(lines).toHaveLength(1);
  });
});

describe("pipeHostLogs", () => {
  it("writes stdout as info, stderr as a warning with the text as the error, and the exit; counts what the limit dropped", () => {
    const child = Object.assign(new EventEmitter(), { pid: 42, stdout: new EventEmitter(), stderr: new EventEmitter() });
    const calls: unknown[][] = [];
    let t = 0;
    pipeHostLogs(
      { ...child, once: (ev: string, cb: never) => child.once(ev, cb), stdout: child.stdout as never, stderr: child.stderr as never, pid: 42 },
      ((...a: unknown[]) => void calls.push(a)) as never,
      createRateLimiter(2, 1000, () => t),
    );
    child.stdout.emit("data", Buffer.from("loaded\n"));
    child.stderr.emit("data", Buffer.from("native failure\nthird\n"));
    expect(calls).toEqual([
      ["info", "host.stdout", { proc: "host", ctx: { line: "loaded", pid: 42 } }],
      ["warn", "host.stderr", { proc: "host", err: { name: "HostStderr", message: "native failure" }, ctx: { pid: 42 } }],
    ]);
    t = 1000;
    child.stdout.emit("data", Buffer.from("again\n"));
    child.emit("exit", 3);
    expect(calls.slice(2)).toEqual([
      ["warn", "log.dropped", { proc: "host", ctx: { dropped: 1 } }],
      ["info", "host.stdout", { proc: "host", ctx: { line: "again", pid: 42 } }],
      ["warn", "host.exit", { proc: "host", ctx: { code: 3, pid: 42 } }],
    ]);
  });
});
