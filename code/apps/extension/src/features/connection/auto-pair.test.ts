import * as v from "valibot";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { PairingFile, autoPair, pairThenCheck, recheckConnection, type PairStore } from "./auto-pair";

const good = { port: 47616, token: "test-token" };

function deps(over: Partial<{ file: unknown; token: string; port: number; paired: boolean }> = {}) {
  const o = { file: good, token: "", port: 47615, paired: false, ...over };
  const save = vi.fn(async () => {});
  const d: PairStore = { saved: async () => o, save };
  return { d, save, file: async () => o.file };
}

describe("PairingFile", () => {
  it.each([
    ["good", good, true],
    ["port 0", { ...good, port: 0 }, false],
    ["port 65536", { ...good, port: 65536 }, false],
    ["fractional port", { ...good, port: 1.5 }, false],
    ["string port", { ...good, port: "47615" }, false],
    ["empty token", { ...good, token: "" }, false],
    ["token of 256", { ...good, token: "x".repeat(256) }, true],
    ["token of 257", { ...good, token: "x".repeat(257) }, false],
    ["missing file", undefined, false],
  ])("%s", (_name, input, ok) => {
    expect(v.safeParse(PairingFile, input).success).toBe(ok);
  });
});

describe("autoPair", () => {
  it("stores a valid file when there is no token", async () => {
    const { d, save, file: f } = deps();
    expect(await autoPair(false, f, d)).toBe(true);
    expect(save).toHaveBeenCalledWith(good);
  });

  it("keeps a token the user typed", async () => {
    const { d, save, file: f } = deps({ token: "typed" });
    expect(await autoPair(false, f, d)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("replaces a typed token once the app rejected it", async () => {
    const { d, save, file: f } = deps({ token: "typed" });
    expect(await autoPair(true, f, d)).toBe(true);
    expect(save).toHaveBeenCalledWith(good);
  });

  it("keeps a token that came from the file until the app rejects it", async () => {
    const { d, save, file: f } = deps({ token: "old", paired: true });
    expect(await autoPair(false, f, d)).toBe(false);
    expect(await autoPair(true, f, d)).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("reports nothing new when the file matches what is saved, so no retry follows", async () => {
    const { d, save, file: f } = deps({ token: "test-token", port: 47616, paired: true });
    expect(await autoPair(true, f, d)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("is silent for a missing or invalid file", async () => {
    for (const file of [undefined, { port: 0, token: "x" }, "nope"]) {
      const { d, save, file: f } = deps({ file });
      expect(await autoPair(true, f, d)).toBe(false);
      expect(save).not.toHaveBeenCalled();
    }
  });

  it("returns false when storage fails", async () => {
    const { d, file: f } = deps();
    d.save = async () => {
      throw new Error("quota");
    };
    expect(await autoPair(false, f, d)).toBe(false);
  });
});

describe("pairThenCheck", () => {
  it("checks the connection once after storing a new pairing", async () => {
    const { d, file: f } = deps();
    const check = vi.fn(async () => {});
    expect(await pairThenCheck(false, check, { file: f, store: d })).toBe(true);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("does not check again when nothing was stored", async () => {
    const { d, file: f } = deps({ token: "typed" });
    const check = vi.fn(async () => {});
    expect(await pairThenCheck(false, check, { file: f, store: d })).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("recheckConnection", () => {
  it("pairs from the file when there is no token, then reports the check", async () => {
    const { d, save, file: f } = deps();
    expect(await recheckConnection(async () => ({ ok: true }), { file: f, store: d })).toBe(true);
    expect(save).toHaveBeenCalledWith(good);
  });

  it("reports false when the app still does not answer, and still checks once", async () => {
    const { d, file: f } = deps({ file: undefined });
    const check = vi.fn(async () => ({ ok: false }));
    expect(await recheckConnection(check, { file: f, store: d })).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe("readPairing", () => {
  const stub = (file: unknown, loop: () => Response | Promise<Response>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => (u.endsWith("pairing.json") ? new Response(JSON.stringify(file)) : loop())),
    );
  afterEach(() => vi.unstubAllGlobals());

  it("returns undefined and reports unavailable when neither the file nor the loopback app answers", async () => {
    const { readPairing } = await import("./auto-pair");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("refused");
      }),
    );
    const onFail = vi.fn();
    expect(await readPairing({ force: true, onFail })).toBeUndefined();
    expect(onFail).toHaveBeenCalledWith("unavailable");
  });

  it("asks loopback when the file holds the rejected token or is invalid", async () => {
    const { readPairing } = await import("./auto-pair");
    const fresh = { port: 5, token: "new" };
    stub({ port: 5, token: "old" }, () => new Response(JSON.stringify(fresh)));
    expect(await readPairing({ staleToken: "old", force: true })).toEqual(fresh);
    stub({ nope: 1 }, () => new Response(JSON.stringify(fresh)));
    expect(await readPairing({ force: true })).toEqual(fresh);
  });

  it("throttles automatic loopback requests but not forced ones", async () => {
    const { readPairing } = await import("./auto-pair");
    const loop = vi.fn(() => new Response("", { status: 409 }));
    stub({}, loop);
    await readPairing({ force: true });
    const perAttempt = loop.mock.calls.length; // one request per port tried (installed and dev app)
    expect(perAttempt).toBeGreaterThan(0);
    expect(await readPairing()).toBeUndefined();
    expect(loop).toHaveBeenCalledTimes(perAttempt);
    await readPairing({ force: true });
    expect(loop).toHaveBeenCalledTimes(perAttempt * 2);
  });
});
