import { describe, expect, it } from "vite-plus/test";
import { requestLoopbackPairing } from "./protocol";

const reply = (status: number, body?: unknown) => (async () => new Response(body === undefined ? "x" : JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("requestLoopbackPairing", () => {
  it.each([
    ["ok", reply(200, { port: 47615, token: "t" }), "paired"],
    ["bad body", reply(200, { port: 0 }), "bad-reply"],
    ["declined", reply(403, { error: "declined" }), "declined"],
    ["not pairing", reply(409), "not-pairing"],
    ["server error", reply(500), "unavailable"],
    ["refused", (async () => { throw new TypeError("fail"); }) as unknown as typeof fetch, "unavailable"],
  ])("%s", async (_n, f, tag) => {
    expect((await requestLoopbackPairing(47615, f)).tag).toBe(tag);
  });
});
