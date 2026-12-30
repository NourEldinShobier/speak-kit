import { describe, expect, it } from "vite-plus/test";
// @ts-expect-error plain ESM script without types
import { bannerExpression, clickExpression, fileBase, parseArgs, redact, selectTargets, stamp, windowName } from "../scripts/shot-lib.mjs";

describe("parseArgs", () => {
  it("defaults to all windows and 1.5 s", () => {
    expect(parseArgs([])).toEqual({ window: "all", clicks: [], wait: 1500, out: undefined });
  });
  it("keeps repeated --click in order", () => {
    expect(parseArgs(["--window", "index", "--click", "A", "--click", "B", "--wait", "200", "--out", "x"])).toEqual({ window: "index", clicks: ["A", "B"], wait: 200, out: "x" });
  });
  it("rejects unknown options, windows, bad waits and missing values", () => {
    expect(() => parseArgs(["--nope", "1"])).toThrow("unknown option");
    expect(() => parseArgs(["--window", "x"])).toThrow("--window");
    expect(() => parseArgs(["--wait", "abc"])).toThrow("--wait");
    expect(() => parseArgs(["--click"])).toThrow("missing value");
  });
});

describe("targets", () => {
  const page = (url: string) => ({ type: "page", url, webSocketDebuggerUrl: "ws://x" });
  const targets = [
    page("http://localhost:5273/hud.html"),
    page("http://localhost:5273/index.html#/dictation"),
    { type: "page", url: "devtools://x" },
    { type: "worker", url: "http://localhost:5273/audio.html" },
  ];
  it("names windows from urls", () => {
    expect(windowName("file:///app/recorder.html?x=1")).toBe("recorder");
    expect(windowName("http://localhost:5273/other.html")).toBeUndefined();
  });
  it("selects pages in window order, or one window", () => {
    expect(selectTargets(targets, "all").map((t: { name: string }) => t.name)).toEqual(["index", "hud"]);
    expect(selectTargets(targets, "audio")).toEqual([]);
  });
});

describe("naming and redaction", () => {
  it("builds folder and file names", () => {
    expect(stamp(new Date("2026-12-19T10:20:30Z"))).toBe("2026-12-19T10-20-30");
    expect(fileBase("hud")).toBe("hud");
    expect(fileBase("index", 1)).toBe("index-2");
  });
  it("hides token-like strings only", () => {
    expect(redact(`key ${"a1".repeat(20)} ok`)).toBe("key [REDACTED] ok");
    expect(redact("No microphone found")).toBe("No microphone found");
  });
});

describe("expressions", () => {
  it("embed their inputs as safe literals and parse as code", () => {
    const click = clickExpression('say "hi"');
    expect(click).toContain(JSON.stringify('say "hi"'));
    expect(() => new Function(`return ${click}`)).not.toThrow();
    expect(() => new Function(`return ${bannerExpression()}`)).not.toThrow();
    expect(bannerExpression()).toContain("getComputedStyle");
  });
});
