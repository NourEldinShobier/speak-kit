import { mkdtemp, open, rm, stat } from "node:fs/promises";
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
    library: Promise.resolve({ importMeeting, list: () => [], keepAudio: async () => {} }),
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
    const quit = service.stop().then(() => service.shutdown()).then(() => (settled = true));
    await expect.poll(() => asked).toBe(true);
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
    expect(await service.discard(left!.id)).toBe(true);
    expect(await service.listUnfinished()).toEqual([]);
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
