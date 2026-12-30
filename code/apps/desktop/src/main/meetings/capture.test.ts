import { mkdtemp, readFile, rm, stat, appendFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createMeetingCapture, MIN_START_BYTES, type CaptureHandlers } from "./capture";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "sk-meet-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

function setup(o: { free?: number; fail?: "mic-denied"; cap?: { samples: number; warnSamples: number } } = {}) {
  const s = { h: undefined as CaptureHandlers | undefined, closed: 0, ducking: [] as boolean[], paused: 0, free: o.free ?? MIN_START_BYTES * 2, tick: () => {} };
  const capture = createMeetingCapture({
    dir,
    ports: { pauseReading: () => void s.paused++, setDuckingBlocked: (b) => s.ducking.push(b) },
    source: () => ({
      open: async (h) => {
        s.h = h;
        return o.fail ? { ok: false, reason: o.fail } : { ok: true };
      },
      close: async () => void s.closed++,
    }),
    ...(o.cap && { cap: o.cap }),
    freeBytes: async () => s.free,
    every: (_, fn) => {
      s.tick = fn;
      return () => {};
    },
  });
  return { s, capture };
}

const block = (value: number, n = 1600) => new Float32Array(n).fill(value);
const size = async (file: string) => (await stat(file)).size;
const recording = (c: ReturnType<typeof setup>["capture"]) => {
  const state = c.state();
  if (state.state !== "recording") throw new Error(state.state);
  return state;
};

describe("meeting capture", () => {
  it("writes both tracks, fills gaps with silence and saves on stop", async () => {
    const { s, capture } = setup();
    await capture.start({ title: "T" });
    s.h!.block(0, block(0.5), block(0));
    s.h!.block(3200, block(0.5), block(0.25));
    expect(recording(capture).elapsedMs).toBe(300);
    expect(recording(capture).levels).toEqual({ you: 0.5, others: 0.25 });
    const end = await capture.stop();
    if (end.state !== "idle") throw new Error(end.state);
    const { meeting } = end.saved!;
    expect([await size(meeting.files.you), await size(meeting.files.others)]).toEqual([9600, 9600]);
    expect((await readFile(meeting.files.you)).readInt16LE(3200)).toBe(0);
    expect(meeting.state).toBe("done");
    expect([s.paused, s.ducking, s.closed]).toEqual([1, [true, false], 1]);
    expect(await capture.listUnfinished()).toEqual([]);
    expect(await capture.discard("unknown")).toBe("yes");
    expect(await capture.discard("../x")).toBe("no");
    // Saved but not in the library yet: it can still be deleted.
    expect(await capture.discard(meeting.id)).toBe("yes");
  });

  it("stops well while the list of recordings is being read", async () => {
    const { s, capture } = setup();
    const lists: Promise<unknown>[] = [];
    // Reads for as long as the stop takes: one read alone meets the replaced file only now and then.
    const read = async () => {
      while (capture.state().state === "stopping") await capture.listUnfinished();
    };
    capture.subscribe((st) => {
      if (st.state === "stopping") lists.push(read(), read(), read());
    });
    const ends: string[] = [];
    for (let i = 0; i < 40; i++) {
      await capture.start({ title: `T${i}` });
      s.h!.block(0, block(0.5), block(0.5));
      const end = await capture.stop();
      ends.push(end.state);
      // Out of the list again: with every earlier meeting left in it, each stop waits behind more reads and a busy computer runs out of time.
      if (end.state === "idle") await capture.discard(end.saved!.meeting.id);
    }
    await Promise.all(lists);
    expect(ends.filter((e) => e !== "idle")).toEqual([]);
  });

  it("keeps one side when the file of the other is gone at Stop, and recovers with silence for it", async () => {
    const { s, capture } = setup();
    await capture.start({ title: "T" });
    s.h!.block(0, block(0.5), block(0.5));
    const { meetingId } = recording(capture);
    const { files } = (await capture.get(meetingId))!;
    await vi.waitFor(async () => expect(await size(files.others)).toBe(3200));
    await rm(files.others);
    expect(await capture.stop()).toMatchObject({ state: "failed", reason: "disk-write", meetingId });
    expect(await size(files.you)).toBe(3200);
    expect(await capture.listUnfinished()).toMatchObject([{ id: meetingId, durationMs: 100 }]);
    await capture.recover(meetingId);
    expect([await size(files.you), await size(files.others)]).toEqual([3200, 3200]);
    expect((await readFile(files.others)).every((b) => b === 0)).toBe(true);
  });

  it("warns about a silent track after 10 s and clears when sound returns", async () => {
    const { s, capture } = setup();
    await capture.start({ title: "T" });
    s.h!.block(0, block(0.5, 160_000), block(0, 160_000));
    expect(recording(capture).silent).toEqual({ you: false, others: true });
    s.h!.block(160_000, block(0.5), block(0.5));
    expect(recording(capture).silent.others).toBe(false);
    await capture.stop();
  });

  it("warns near the cap and stops at it", async () => {
    const { s, capture } = setup({ cap: { samples: 4800, warnSamples: 3200 } });
    await capture.start({ title: "T" });
    s.h!.block(0, block(0.1), block(0.1));
    expect(recording(capture).capWarning).toBe(false);
    s.h!.block(1600, block(0.1), block(0.1));
    expect(recording(capture).capWarning).toBe(true);
    s.h!.block(3200, block(0.1, 3200), block(0.1, 3200));
    const end = await capture.stop();
    if (end.state !== "idle") throw new Error(end.state);
    expect(end.saved!.endedBy).toBe("cap");
    expect(await size(end.saved!.meeting.files.you)).toBe(9600);
  });

  it("refuses to start on a nearly full disk, and stops a running one", async () => {
    const low = setup({ free: MIN_START_BYTES - 1 });
    expect(await low.capture.start({ title: "T" })).toEqual({ state: "failed", reason: "low-space" });
    expect(low.s.paused).toBe(0);
    const { s, capture } = setup();
    await capture.start({ title: "T" });
    s.free = 1;
    for (let i = 0; i < 30; i++) {
      s.h!.block(i * 1600, block(0.1), block(0.1));
      s.tick();
    }
    await expect.poll(() => capture.state().state).toBe("failed");
    expect(capture.state()).toMatchObject({ state: "failed", reason: "disk-full" });
  });

  it("removes the empty meeting when the source cannot open", async () => {
    const { s, capture } = setup({ fail: "mic-denied" });
    expect(await capture.start({ title: "T" })).toEqual({ state: "failed", reason: "mic-denied" });
    expect(await capture.listUnfinished()).toEqual([]);
    expect(s.ducking).toEqual([true, false]);
  });

  it("fails when blocks stop arriving or the page dies", async () => {
    const stalled = setup();
    await stalled.capture.start({ title: "T" });
    for (let i = 0; i < 10; i++) stalled.s.tick();
    await stalled.capture.stop();
    expect(stalled.capture.state()).toMatchObject({ state: "failed", reason: "capture-lost" });
    const dead = setup();
    await dead.capture.start({ title: "T" });
    dead.s.h!.died();
    await dead.capture.stop();
    expect(dead.capture.state()).toMatchObject({ state: "failed", reason: "capture-lost" });
  });

  it("recovers a killed recording with torn files, or discards it", async () => {
    const first = setup();
    await first.capture.start({ title: "Killed" });
    first.s.h!.block(0, block(0.5), block(0.5));
    const { meetingId } = recording(first.capture);
    const { capture } = setup(); // the next launch
    await expect.poll(async () => (await capture.listUnfinished())[0]?.durationMs).toBe(100);
    const [left] = await capture.listUnfinished();
    await appendFile(left!.files.you, Buffer.alloc(3)); // cut off mid sample
    const got = await capture.recover(meetingId);
    expect(got).toMatchObject({ title: "Killed", state: "done" });
    expect([await size(got!.files.you), await size(got!.files.others)]).toEqual([3202, 3202]);

    await first.capture.stop();
    const second = setup();
    await second.capture.start({ title: "Other" });
    const id = recording(second.capture).meetingId;
    expect(await second.capture.discard(id)).toBe("no");
    expect(await capture.discard(id)).toBe("yes");
    expect(await capture.get(id)).toBeUndefined();
    await second.capture.stop();
  });
});
