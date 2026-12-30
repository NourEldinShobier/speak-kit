import { describe, expect, it } from "vite-plus/test";
import { createTrackKeeper, RETRY_MS } from "./track-keeper";

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const s = { fail: false, opened: 0, closed: 0, end: () => {}, waits: [] as number[], retry: () => {}, status: [] as string[] };
  const keeper = createTrackKeeper({
    open: async () => {
      if (s.fail) throw new Error("gone");
      s.opened++;
      return { onEnded: (cb) => (s.end = cb), close: () => void s.closed++ };
    },
    onStatus: (x) => s.status.push(x),
    after: (ms, fn) => {
      s.waits.push(ms);
      s.retry = fn;
      return () => {};
    },
  });
  return { s, keeper };
}

describe("track keeper", () => {
  it("reopens an ended track, waiting longer between failures", async () => {
    const { s, keeper } = setup();
    await keeper.start();
    s.fail = true;
    s.end();
    await tick();
    s.retry();
    await tick();
    s.fail = false;
    s.retry();
    await tick();
    expect(s.waits).toEqual(RETRY_MS.slice(0, 2));
    expect(s.status).toEqual(["lost", "reopened"]);
    expect([s.opened, s.closed]).toEqual([2, 1]);
  });

  it("keeps the old track when a device change cannot open the new one", async () => {
    const { s, keeper } = setup();
    await keeper.start();
    s.fail = true;
    await keeper.reopen();
    expect([s.closed, s.status.length, s.waits.length]).toEqual([0, 0, 0]);
    s.fail = false;
    await keeper.reopen();
    expect([s.opened, s.closed, s.status]).toEqual([2, 1, ["reopened"]]);
  });

  it("opens nothing after stop", async () => {
    const { s, keeper } = setup();
    await keeper.start();
    keeper.stop();
    await keeper.reopen();
    expect([s.opened, s.closed]).toEqual([1, 1]);
  });
});
