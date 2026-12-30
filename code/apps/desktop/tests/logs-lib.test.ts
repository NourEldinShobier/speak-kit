import { describe, expect, it } from "vite-plus/test";
// @ts-expect-error plain ESM script without types
import { analyze, followLines, formatRecord, formatReport, parseArgs, parseLine, pickRunFile } from "../scripts/logs-lib.mjs";

const rec = (evt: string, level = "info", extra: Record<string, unknown> = {}) => JSON.stringify({ ts: "2026-01-02T03:04:05.678Z", level, proc: "main", evt, ...extra });

describe("parseArgs", () => {
  it("has defaults and reads every option", () => {
    expect(parseArgs([], "D")).toEqual({ dir: "D", run: undefined, level: "warn", last: 20, follow: false });
    expect(parseArgs(["--dir", "X", "--run", "r1", "--level", "error", "--last", "3", "--follow"], "D")).toEqual({ dir: "X", run: "r1", level: "error", last: 3, follow: true });
  });
  it("rejects unknown options, bad levels, bad counts and missing values", () => {
    for (const bad of [["--nope"], ["--level", "info"], ["--last", "0"], ["--last", "x"], ["--run"], ["--dir", "--follow"]]) expect(() => parseArgs(bad, "D")).toThrow();
  });
});

describe("pickRunFile", () => {
  const files = [
    { name: "main.log", modified: 9 },
    { name: "run-a.ndjson", modified: 1 },
    { name: "run-b.ndjson", modified: 3 },
    { name: "run-c.ndjson", modified: 2 },
  ];
  it("takes the newest run file, or the one whose name has the id", () => {
    expect(pickRunFile(files, undefined)).toBe("run-b.ndjson");
    expect(pickRunFile(files, "c")).toBe("run-c.ndjson");
    expect(pickRunFile(files, "zzz")).toBeNull();
    expect(pickRunFile([{ name: "main.log", modified: 1 }], undefined)).toBeNull();
  });
});

describe("formatRecord", () => {
  it("shows time, level, process, event, error and context, and leaves out redacted fields", () => {
    const line = formatRecord(JSON.parse(rec("ipc.error", "error", { err: { name: "TypeError", message: "bad\nsecond line", stack: "at x" }, ctx: { run: "r1", text: "[redacted]", n: 2 } })));
    expect(line).toBe("03:04:05.678 error main ipc.error TypeError: bad run=r1 n=2");
  });
  it("shows an error code with its arguments", () => {
    expect(formatRecord(JSON.parse(rec("engine.load", "warn", { err: { code: "no-free-port", args: { from: 1, to: 2 } } })))).toBe("03:04:05.678 warn  main engine.load no-free-port from=1 to=2");
  });
});

describe("parseLine", () => {
  it("keeps a torn line as log.unparsed instead of failing", () => {
    expect(parseLine('{"ts":"2026')).toMatchObject({ evt: "log.unparsed" });
    expect(parseLine(rec("app.start"))).toMatchObject({ evt: "app.start" });
  });
});

describe("analyze", () => {
  const text = [
    rec("run.start", "info", { ctx: { restarts: 0 } }),
    rec("a.one"),
    rec("a.two"),
    rec("a.three"),
    rec("a.four"),
    rec("engine.load", "warn"),
    rec("a.five"),
    rec("run.start", "info", { ctx: { restarts: 1, reason: "changed main/x.ts" } }),
    rec("ipc.error", "error"),
    "",
  ].join("\n");

  it("prints each warning or error with the 3 lines before it, without repeating shared context", () => {
    const a = analyze(text);
    expect(a.problems).toBe(2);
    expect(a.entries[0].context).toHaveLength(3);
    expect(a.entries[0].line).toContain("engine.load");
    expect(a.entries[1].context).toHaveLength(2); // a.five and run.start; the line before them is shown above... only new ones are added
    expect(a.entries[1].line).toContain("ipc.error");
  });

  it("filters by level and by count", () => {
    expect(analyze(text, { level: "error" }).entries.map((e: { line: string }) => e.line)).toEqual([expect.stringContaining("ipc.error")]);
    expect(analyze(text, { last: 1 }).entries).toHaveLength(1);
  });

  it("counts events, finds the last run.start and the restarts", () => {
    const a = analyze(text);
    expect(a.counts["run.start"]).toBe(2);
    expect(a.counts["a.one"]).toBe(1);
    expect(a.restarts).toBe(1);
    expect(a.lastStart.ctx.reason).toBe("changed main/x.ts");
    expect(analyze("").restarts).toBe(0);
  });

  it("formats a report with all three parts", () => {
    const out = formatReport(analyze(text), { file: "run-x.ndjson", level: "warn" });
    expect(out).toContain("run-x.ndjson: 9 lines, 2 at warn or worse");
    expect(out).toContain("1 restart in this file");
    expect(out).toContain("> 03:04:05.678 warn  main engine.load");
    expect(out).toMatch(/2\s+run\.start/);
  });

  it("never prints a redacted field", () => {
    const out = formatReport(analyze(rec("x.y", "error", { ctx: { prompt: "[redacted]", ok: 1 } })), { file: "f", level: "warn" });
    expect(out).not.toContain("prompt");
    expect(out).toContain("ok=1");
  });
});

describe("followLines", () => {
  it("prints warnings, errors and run.start, keeps a torn last line for the next read", () => {
    const first = followLines(`${rec("a.b")}\n${rec("c.d", "warn")}\n${rec("run.start")}\n{"ts":"20`, "", "warn");
    expect(first.out).toHaveLength(2);
    expect(first.out[0]).toContain("c.d");
    expect(first.rest).toBe('{"ts":"20');
    const second = followLines(`26","level":"error","proc":"main","evt":"e.f"}\n`, first.rest, "warn");
    expect(second.out).toEqual([expect.stringContaining("e.f")]);
  });
});
