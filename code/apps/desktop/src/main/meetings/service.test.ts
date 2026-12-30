import { mkdtemp, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createMeetingCapture, MIN_START_BYTES, type CaptureHandlers } from "./capture";
import { createMeetingService, type MeetingLibrary } from "./service";
import { createMeetingStore } from "./store";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "sk-meet-svc-"))));
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const block = () => new Float32Array(1600).fill(0.5);

function setup(importMeeting: MeetingLibrary["importMeeting"]) {
  const s = { h: undefined as CaptureHandlers | undefined };
  const capture = createMeetingCapture({
    dir,
    ports: { pauseReading: () => {}, setDuckingBlocked: () => {} },
    source: () => ({ open: async (h) => ((s.h = h), { ok: true }), close: async () => {} }),
    freeBytes: async () => MIN_START_BYTES * 2,
    every: () => () => {},
  });
  const service = createMeetingService({
    capture,
    library: Promise.resolve({ importMeeting, list: () => [], typedNotes: async () => "", keepAudio: async () => {}, setTypedNotes: async () => false, rename: async () => {} }),
    language: () => "auto",
    onState: () => {},
    onSilent: () => {},
    onTranscriptReady: () => {},
    warn: () => {},
  });
  return { s, capture, service };
}

describe("meeting service", () => {
  it("holds the quit while a recording that failed is still being added", async () => {
    let finish = () => {};
    let asked = false;
    const { s, service } = setup(async () => {
      asked = true;
      await new Promise<void>((r) => (finish = r));
      return { ok: true, id: "x" };
    });
    await service.start({ title: "T" });
    s.h!.block(0, block(), block());
    s.h!.died();
    let settled = false;
    const quit = service
      .stop()
      .then(() => service.shutdown())
      .then(() => (settled = true));
    // Real files are flushed before this: on a busy disk one second is not enough.
    await expect.poll(() => asked, { timeout: 4_000 }).toBe(true);
    expect([service.active(), service.pending(), settled]).toEqual([false, true, false]);
    finish();
    await quit;
    expect(service.pending()).toBe(false);
  });

  it("lists a saved meeting the library refused, and discards it", async () => {
    const { s, service } = setup(async () => ({ ok: false }));
    await service.start({ title: "T" });
    s.h!.block(0, block(), block());
    await service.stop();
    const [left] = await service.listUnfinished();
    expect(left).toMatchObject({ title: "T", state: "done" });
    expect(await service.discard(left!.id)).toBe("yes");
    expect(await service.listUnfinished()).toEqual([]);
  });

  it("says when Stop and delete could not delete everything, and never adds that recording", async () => {
    let added = 0;
    const { s, capture, service } = setup(async () => (added++, { ok: true, id: "x" }));
    const real = capture.discard;
    capture.discard = async () => "later";
    await service.start({ title: "T" });
    s.h!.block(0, block(), block());
    expect(await service.stopAndDelete()).toBe("later");
    capture.discard = async () => "no";
    const [left] = await service.listUnfinished();
    expect(await service.discard(left!.id)).toBe("no");
    expect(added).toBe(0);
    capture.discard = real;
    expect(await service.discard(left!.id)).toBe("yes");
  });

  it("a recording marked as deleted is not listed or added at the next start, and its rest goes", async () => {
    let added = 0;
    const { s, capture, service } = setup(async () => (added++, { ok: false }));
    await service.start({ title: "T" });
    s.h!.block(0, block(), block());
    await service.stop();
    const [left] = await service.listUnfinished();
    // The deletion got as far as the mark: something held the sound.
    const file = path.join(dir, left!.id, "meeting.json");
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), deleted: true }));
    added = 0;
    expect(await capture.listSaved()).toEqual([]);
    await service.init();
    expect([added, await service.listUnfinished(), await readdir(dir)]).toEqual([0, [], []]);
  });

  it("the quit waits for notes that are being saved", async () => {
    const { s, service } = setup(async () => ({ ok: true, id: "x" }));
    const st = await service.start({ title: "T" });
    s.h!.block(0, block(), block());
    if (st.state !== "recording") throw new Error(st.state);
    const save = service.saveTypedNotes(st.meetingId, "last words");
    expect(service.pending()).toBe(true);
    expect(await save).toBe(true);
    expect(await service.typedNotes(st.meetingId)).toBe("last words");
    await service.stopAndDelete();
    expect(service.pending()).toBe(false);
  });

  it("takes nothing more after a failed write, and leaves both tracks the same length", async () => {
    const probe = await open(path.join(dir, "probe"), "w");
    const proto = Object.getPrototypeOf(probe) as { write(b: Buffer, at: number): Promise<{ bytesWritten: number }> };
    await probe.close();
    const real = proto.write;
    let calls = 0;
    vi.spyOn(proto, "write").mockImplementation(async function (this: unknown, b: Buffer, at: number) {
      // The second block's "others": an odd number of bytes lands, then the disk is full. Later writes would succeed.
      if (++calls === 4) await real.call(this, b.subarray(0, 101), at);
      if (calls === 4) throw Object.assign(new Error("full"), { code: "ENOSPC" });
      return real.call(this, b, at);
    });
    const writer = await createMeetingStore(dir).create("T", 1);
    await writer.append(block(), block());
    await expect(writer.append(block(), block())).rejects.toThrow("full");
    await writer.append(block(), block());
    const m = await writer.finish();
    expect([(await stat(m.files.you)).size, (await stat(m.files.others)).size]).toEqual([3300, 3300]);
  });
});
