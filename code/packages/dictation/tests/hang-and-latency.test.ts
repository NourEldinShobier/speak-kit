import { describe, expect, it } from "vite-plus/test";
import { rig } from "./fakes";

describe("an inserter that never answers", () => {
  it("fails the take, saves the text, and the next dictation still pastes", async () => {
    const r = await rig({ keepReady: true });
    const first = r.ins.inserter.insert;
    r.ins.inserter.insert = () => new Promise<never>(() => undefined); // the paste step hangs (clipboard held open, window gone)
    await r.hold(1000);
    await r.time.advance(25_000);
    expect(r.dictation.state()).not.toMatchObject({ status: "pasting" });
    expect((await r.dictation.history.list()).map((e) => e.text)).toEqual(["Hello world "]); // the text is not lost
    r.ins.inserter.insert = first;
    await r.hold(1000);
    await r.time.advance(3000);
    expect(r.ins.inserted.map((i) => i.text)).toEqual(["Hello world "]);
  });
});

describe("key-up to paste latency with a fake engine", () => {
  it("our code adds under 50 ms of real time between key-up and the paste call", async () => {
    const r = await rig({ keepReady: true });
    await r.hold(1000); // warm-up take: module and JIT costs are not what a user feels
    await r.time.advance(3000);
    const runs: { real: number; virtual: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const before = r.ins.inserted.length;
      const down = r.keys.send("ControlRight", true, r.time.clock.now());
      await r.time.advance(1000);
      const virtualUp = r.time.clock.now();
      const t0 = performance.now();
      const up = r.keys.send("ControlRight", false, virtualUp);
      let virtual = 0;
      while (r.ins.inserted.length === before && virtual < 5000) {
        await r.time.advance(10);
        virtual += 10;
      }
      runs.push({ real: performance.now() - t0, virtual });
      void down;
      void up;
      await r.time.advance(3000);
    }
    const worst = Math.max(...runs.map((x) => x.real));
    console.log(`latency real ms ${runs.map((x) => x.real.toFixed(1)).join(",")}; virtual ms to paste ${runs.map((x) => x.virtual).join(",")}`);
    expect(r.ins.inserted.length).toBeGreaterThanOrEqual(6);
    expect(worst).toBeLessThan(50);
  });
});
