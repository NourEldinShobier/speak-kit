import { describe, expect, it } from "vite-plus/test";
import { DesktopFault } from "./errors";
import { buildRecord, createRateLimiter, errOf, redact, redactValue, smallCtx } from "./log-record";

const PAIRING = "0123456789abcdef".repeat(4);
const KEY = "sk-proj-AbCdEf0123456789_xyz-ABCDEF";

describe("redact", () => {
  it("blanks keys, bearer tokens, Authorization headers and the pairing token", () => {
    const text = `a ${KEY} b ek_68af296e8e408191 c Bearer ${PAIRING} d authorization: Basic dXNlcjpwdw== e apiKey=abc12345 f "token":"zzz999"`;
    const out = redact(text);
    for (const s of [KEY, "ek_68af296e8e408191", PAIRING, "dXNlcjpwdw==", "abc12345", "zzz999"]) expect(out).not.toContain(s);
    expect(out).toContain("Bearer [redacted]");
  });

  it("blanks both kinds of Google key", () => {
    for (const s of ["AIzaFakeFakeFake_0123456789-abcdefgh", "AQ.Ab8FakeFakeFake_0123456789-abcdefgh"]) expect(redact(`failed: ${s}, twice`)).toBe("failed: [redacted], twice");
  });

  it("blanks a token inside JSON that was escaped once", () => {
    expect(redact(JSON.stringify({ msg: JSON.stringify({ token: "secretvalue1" }) }))).not.toContain("secretvalue1");
  });

  it("leaves ordinary text alone", () => {
    expect(redact("desk-top, risk-free, ek_ and sk-, token expired, a bearer of news")).toBe("desk-top, risk-free, ek_ and sk-, token expired, a bearer of news");
  });
});

describe("redactValue", () => {
  it("blanks text, transcript, prompt and credential fields at any depth, whatever they hold", () => {
    const out = redactValue({ text: "hello world", a: { transcript: "t", list: [{ prompt: "p", n: 1 }] }, Authorization: "Bearer x", ok: "fine" });
    expect(out).toEqual({ text: "[redacted]", a: { transcript: "[redacted]", list: [{ prompt: "[redacted]", n: 1 }] }, Authorization: "[redacted]", ok: "fine" });
  });

  it("redacts strings and Errors, passes numbers, stops at depth", () => {
    expect(redactValue(`k ${KEY}`)).toBe("k [redacted]");
    expect((redactValue(new Error(`x ${KEY}`)) as Error).message).toBe("x [redacted]");
    expect(redactValue(3)).toBe(3);
    const deep: Record<string, unknown> = {};
    deep.self = deep;
    expect(JSON.stringify(redactValue(deep))).toContain("[deep]");
  });
});

describe("buildRecord", () => {
  const ts = new Date("2026-01-02T03:04:05.000Z");

  it("has ts, level, proc, evt and only the optional fields that were given", () => {
    expect(buildRecord({ ts, level: "info", proc: "main", evt: "app.start" })).toEqual({ ts: "2026-01-02T03:04:05.000Z", level: "info", proc: "main", evt: "app.start" });
  });

  it("keeps a code with its arguments and an Error with name, message and stack, redacted", () => {
    expect(errOf(new DesktopFault({ code: "no-free-port", args: { from: 1, to: 2 } }))).toEqual({ code: "no-free-port", args: { from: 1, to: 2 } });
    const e = errOf(new Error(`bad ${KEY}`));
    expect(e).toMatchObject({ name: "Error", message: "bad [redacted]" });
    expect(JSON.stringify(e)).not.toContain(KEY);
    expect(buildRecord({ ts, level: "error", proc: "host", evt: "ipc.error", err: errOf(new Error(`x ${KEY}`)) }).err).toMatchObject({ message: "x [redacted]" });
  });

  it("caps a long message at 2 KB", () => {
    const err = errOf(new Error("x".repeat(5000)));
    expect("message" in err && err.message.length).toBeLessThan(2100);
  });

  it("turns a name that is not dotted lower case into log.line and keeps the text", () => {
    expect(buildRecord({ ts, level: "info", proc: "main", evt: "Something happened" })).toMatchObject({ evt: "log.line", ctx: { msg: "Something happened" } });
  });
});

describe("smallCtx", () => {
  it("keeps scalars, drops nested values and odd keys, blanks content fields, caps strings and count", () => {
    const out = smallCtx({ run: "r1", n: 2, ok: true, none: null, obj: { a: 1 }, arr: [1], "bad key": 1, text: "spoken", inf: Infinity, long: "y".repeat(500), f: () => 1 });
    expect(out).toMatchObject({ run: "r1", n: 2, ok: true, none: null, text: "[redacted]" });
    expect(out).not.toHaveProperty("obj");
    expect(out).not.toHaveProperty("arr");
    expect(out).not.toHaveProperty("bad key");
    expect(out).not.toHaveProperty("inf");
    expect((out!.long as string).length).toBeLessThan(210);
    expect(Object.keys(smallCtx(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i])))!)).toHaveLength(12);
    expect(smallCtx({ a: { b: 1 } })).toBeUndefined();
  });
});

describe("createRateLimiter", () => {
  it("lets 20 calls through per second, refuses the rest and reports how many when the next second opens", () => {
    let t = 0;
    const r = createRateLimiter(20, 1000, () => t);
    const results = Array.from({ length: 25 }, () => r.take());
    expect(results.filter((x) => x.ok)).toHaveLength(20);
    expect(results.every((x) => x.dropped === 0)).toBe(true);
    t = 999;
    expect(r.take()).toEqual({ ok: false, dropped: 0 });
    t = 1000;
    expect(r.take()).toEqual({ ok: true, dropped: 6 });
    expect(r.take()).toEqual({ ok: true, dropped: 0 });
  });
});
