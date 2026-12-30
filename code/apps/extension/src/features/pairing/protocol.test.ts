import { describe, expect, it } from "vite-plus/test";
import { requestLoopbackPairing, requestLoopbackPairingAny } from "./protocol";

const reply = (status: number, body?: unknown) => (async () => new Response(body === undefined ? "x" : JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("requestLoopbackPairingAny", () => {
  it("falls through the saved, installed and dev ports and stops at the first that answers", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      if (!u.includes(":47625")) throw new TypeError("refused");
      return new Response(JSON.stringify({ port: 47625, token: "t" }));
    }) as unknown as typeof fetch;
    expect(await requestLoopbackPairingAny(50000, f)).toEqual({ tag: "paired", pairing: { port: 47625, token: "t" } });
    expect(urls.map((u) => u.match(/:(\d+)\//)![1])).toEqual(["50000", "47615", "47625"]);
  });
  it("does not ask the next port after a declined answer, and asks each port once", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => (urls.push(u), new Response("x", { status: 403 }))) as unknown as typeof fetch;
    expect((await requestLoopbackPairingAny(47615, f)).tag).toBe("declined");
    expect(urls).toHaveLength(1);
  });
  it("asks the dev app when the installed app is up but not pairing (both running), and reports not-pairing when none is", async () => {
    const urls: string[] = [];
    const only = (open: string) =>
      (async (u: string) => (urls.push(u), u.includes(open) ? new Response(JSON.stringify({ port: 47625, token: "t" })) : new Response("x", { status: 409 }))) as unknown as typeof fetch;
    expect((await requestLoopbackPairingAny(47615, only(":47625"))).tag).toBe("paired");
    expect(urls.map((u) => u.match(/:(\d+)\//)![1])).toEqual(["47615", "47625"]);
    expect((await requestLoopbackPairingAny(47615, only(":1"))).tag).toBe("not-pairing");
  });
  it("is unavailable when no port answers", async () => {
    const f = (async () => {
      throw new TypeError("refused");
    }) as unknown as typeof fetch;
    expect((await requestLoopbackPairingAny(47615, f)).tag).toBe("unavailable");
  });
});

describe("requestLoopbackPairing", () => {
  it.each([
    ["ok", reply(200, { port: 47615, token: "t" }), "paired"],
    ["bad body", reply(200, { port: 0 }), "bad-reply"],
    ["declined", reply(403, { error: "declined" }), "declined"],
    ["not pairing", reply(409), "not-pairing"],
    ["server error", reply(500), "unavailable"],
    [
      "refused",
      (async () => {
        throw new TypeError("fail");
      }) as unknown as typeof fetch,
      "unavailable",
    ],
  ])("%s", async (_n, f, tag) => {
    expect((await requestLoopbackPairing(47615, f)).tag).toBe(tag);
  });
});
