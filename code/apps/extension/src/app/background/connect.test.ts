import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("./self-update", () => ({ checkSelfUpdate: async () => {}, clientHeaders: () => ({}) }));

const data: Record<string, unknown> = {};
const app = { up: true, token: "good-test-token", calls: 0, upAfter: 0 };

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.resetModules();
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(app, { up: true, calls: 0, upAfter: 0 });
  const area = {
    get: async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, data[k]])),
    set: async (o: Record<string, unknown>) => void Object.assign(data, o),
  };
  (globalThis as unknown as { chrome: unknown }).chrome = { storage: { sync: area, local: area, session: area } };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (input === "/pairing.json") return reply({ port: 47615, token: app.token });
    if (++app.calls <= app.upAfter || !app.up) throw new TypeError("refused");
    if (input.endsWith("/v1/health")) return reply({ app: "speakkit", version: "1", apiVersion: 1, engine: { id: "kokoro", state: "ready" } });
    const auth = new Headers(init?.headers).get("authorization");
    return auth === `Bearer ${app.token}` ? reply({}) : reply({}, 401);
  });
});

const load = async () => ({ ...(await import("./connection")), ...(await import("../../features/settings")) });

describe("connecting to the app without the options page", () => {
  it("pairs on the first check when there is no token", async () => {
    const c = await load();
    expect((await c.getHealthResult()).ok).toBe(true);
    expect(await c.getToken()).toBe(app.token);
  });

  it("pairs again when the app rejects the saved token", async () => {
    const c = await load();
    await c.savePairing("stale-test-token", 47615);
    expect((await c.getHealthResult()).ok).toBe(true);
    expect(await c.getToken()).toBe(app.token);
  });

  it("waits out an app that is still starting", async () => {
    const c = await load();
    app.upAfter = 1;
    await c.connect([0, 0]);
    expect(await c.getToken()).toBe(app.token);
  });

  it("gives up after the delays and connects on the next call once the app runs", async () => {
    const c = await load();
    app.up = false;
    await c.connect([0, 0]);
    expect(await c.getToken()).toBe("");
    app.up = true;
    await c.connect([0, 0]);
    expect(await c.getToken()).toBe(app.token);
  });
});
