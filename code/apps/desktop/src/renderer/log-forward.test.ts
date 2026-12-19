import { describe, expect, it } from "vite-plus/test";
import { installLogForwarding, report } from "./log-forward";

describe("report", () => {
  it("sends the message and stack of an Error, cut to 2 KB", () => {
    const sent: unknown[] = [];
    const api = { logEvent: async (e: unknown) => void sent.push(e) };
    const err = new Error("x".repeat(5000));
    report("error", err, { source: "a.js:1", api });
    expect(sent).toHaveLength(1);
    const e = sent[0] as { kind: string; message: string; stack: string; source: string };
    expect(e.kind).toBe("error");
    expect(e.message.length).toBeLessThanOrEqual(2051);
    expect(e.stack.length).toBeLessThanOrEqual(2051);
    expect(e.source).toBe("a.js:1");
  });

  it("does nothing without the call, and never throws when it fails", () => {
    expect(() => report("error", "x", { api: {} })).not.toThrow();
    expect(() => report("rejection", "x", { api: { logEvent: () => Promise.reject(new Error("closed")) } })).not.toThrow();
  });
});

describe("installLogForwarding", () => {
  it("listens for error and unhandledrejection", () => {
    const seen: string[] = [];
    installLogForwarding({ addEventListener: (t: string) => void seen.push(t) } as never);
    expect(seen).toEqual(["error", "unhandledrejection"]);
  });
});
