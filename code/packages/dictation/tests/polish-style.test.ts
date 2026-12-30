import { describe, expect, it } from "vite-plus/test";
import { rig } from "./fakes";

describe("polish with a general writing style", () => {
  const run = async (settings: Parameters<typeof rig>[0]) => {
    const asked: unknown[] = [];
    const r = await rig({ keepReady: true, rewrite: { enabled: true }, ...settings }, undefined, {
      rewriter: { rewrite: async (request) => (asked.push(request), "Hello there world.") },
    });
    r.stt.state.result = { ok: true, text: "um hello there world" };
    await r.hold(1000);
    await r.time.advance(200);
    return { asked, text: r.ins.inserted[0]?.text };
  };

  it("rewrites an app that has no entry of its own", async () => {
    const { asked, text } = await run({ rewriteDefault: "tidy", appTones: { slack: "message" } });
    expect(asked).toHaveLength(1);
    expect(text).toBe("Hello there world. ");
  });

  it("leaves an app with no entry alone without a general style", async () => {
    expect((await run({ rewriteDefault: "off", appTones: { slack: "message" } })).asked).toHaveLength(0);
  });
});
