import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron-log/main", () => ({ default: {} }));
const { createRendererLog, procOfSource, sourceOf } = await import("./renderer-log");
const { createRateLimiter } = await import("../shared/log-record");

describe("createRendererLog", () => {
  const make = () => {
    const calls: unknown[][] = [];
    let t = 0;
    const rl = createRendererLog(
      ((...a: unknown[]) => void calls.push(a)) as never,
      createRateLimiter(20, 1000, () => t),
    );
    return { rl, calls, at: (ms: number) => void (t = ms) };
  };

  it("writes an error a window reported, as process renderer", () => {
    const { rl, calls } = make();
    rl.entry({ kind: "rejection", message: "boom", stack: "at x", source: "main.js:3" });
    expect(calls).toEqual([["error", "unhandled.rejection", { proc: "renderer", err: { name: "Error", message: "boom", stack: "at x" }, ctx: { source: "main.js:3" } }]]);
  });

  it("writes console warnings and errors, not info or debug, and tells the preload apart", () => {
    const { rl, calls } = make();
    rl.console({ level: "warning", message: "w", lineNumber: 4, sourceId: "http://localhost:5273/src/App.tsx?t=1" });
    rl.console({ level: "error", message: "e", lineNumber: 1, sourceId: "file:///app/dist/preload/index.cjs" });
    rl.console({ level: "info", message: "i", lineNumber: 1, sourceId: "x" });
    rl.console({ level: "debug", message: "d", lineNumber: 1, sourceId: "x" });
    expect(calls.map((c) => [c[0], c[1], (c[2] as { proc: string }).proc])).toEqual([
      ["warn", "renderer.console", "renderer"],
      ["error", "renderer.console", "preload"],
    ]);
    expect(calls[0]![2]).toMatchObject({ ctx: { source: "App.tsx:4" } });
  });

  it("lets 20 a second through, drops the rest and writes how many were dropped when the next second opens", () => {
    const { rl, calls, at } = make();
    for (let i = 0; i < 30; i++) rl.entry({ kind: "error", message: `m${i}` });
    expect(calls).toHaveLength(20);
    at(1000);
    rl.entry({ kind: "error", message: "next" });
    expect(calls[20]).toEqual(["warn", "log.dropped", { proc: "renderer", ctx: { dropped: 10 } }]);
    expect(calls).toHaveLength(22);
  });
});

describe("sourceOf", () => {
  it("keeps the file and line, drops folder and query", () => {
    expect(sourceOf("C:\\Users\\me\\app\\x.js?v=2", 7)).toBe("x.js:7");
    expect(sourceOf("http://localhost/a/b.tsx#h", 0)).toBe("b.tsx");
    expect(procOfSource("file:///app/preload/index.cjs")).toBe("preload");
    expect(procOfSource("http://localhost/index.html")).toBe("renderer");
  });
});
