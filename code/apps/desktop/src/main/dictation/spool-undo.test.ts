import { describe, expect, it } from "vite-plus/test";
import type { Transcriber } from "@speakkit/dictation";
import { fakeRecorder, fakeStorage, rig } from "../../../../../packages/dictation/tests/fakes";
import { createSpooledRecorder } from "./spooled-recorder";
import type { Spool } from "./spool";

/** The takes "on disk", by id, with the state a restart would find. */
async function sending(secondLanguage = false) {
  const disk = new Map<string, string>();
  let n = 0;
  const spool: Spool = {
    async begin() {
      const id = `t${n++}`;
      disk.set(id, "recording");
      return id;
    },
    async append() {},
    async seal(id, state = "pending") {
      if (disk.has(id)) disk.set(id, state);
    },
    async finish(id) {
      disk.delete(id);
    },
    async recover() {
      return [];
    },
    async sweep() {},
    async clear() {},
  };
  let takes = 0;
  const transcriber: Transcriber = {
    async transcribe(req) {
      if (takes++) return { ok: true, text: "again" };
      req.sending?.("openai");
      await new Promise<void>((done) => req.signal?.addEventListener("abort", () => done(), { once: true }));
      return { ok: false, code: "failed" };
    },
  };
  const spooled = createSpooledRecorder(fakeRecorder().recorder, spool, { rate: 16_000 });
  const settings = secondLanguage ? { secondKey: "F9", secondLanguage: "de" } : {};
  const r = await rig(settings, fakeStorage(), { transcriber, recorder: spooled, settled: (c, done) => spooled.settled(c, done), held: (c, x) => spooled.held(c, x) });
  r.press(secondLanguage ? "F9" : undefined);
  await r.time.advance(1000);
  r.release(secondLanguage ? "F9" : undefined);
  await r.time.advance(2000);
  r.press("Escape");
  await r.time.advance(100);
  return { r, disk };
}

describe("a take cancelled while it is sent, with the copy on disk", () => {
  it.each([false, true])("is marked cancelled, and Undo leaves nothing behind (second language: %s)", async (second) => {
    const { r, disk } = await sending(second);
    expect([...disk.values()]).toEqual(["cancelled"]);
    expect(r.dictation.undoCancel()).toBe(true);
    await r.time.advance(2000);
    expect(r.ins.inserted).toHaveLength(1);
    expect([...disk.values()]).toEqual([]);
  });
});
