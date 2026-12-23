import { describe, expect, it } from "vite-plus/test";
import type { Transcriber } from "../src";
import { fakeStorage, loud, rig, target } from "./fakes";

/** A transcriber that sends the first live take online and hangs until cancelled; later takes answer. */
function sending() {
  const lives: boolean[] = [];
  const transcriber: Transcriber = {
    async transcribe(req) {
      lives.push(req.live === true);
      if (lives.length > 1) return { ok: true, text: "again", online: { service: "openai" } };
      req.sending?.("openai");
      await new Promise<void>((done) => req.signal?.addEventListener("abort", () => done(), { once: true }));
      return { ok: false, code: "failed" };
    },
  };
  return { transcriber, lives };
}

describe("a take sent to an online speech service", () => {
  it("is cancelled by the cancel key with nothing inserted, and Undo sends it again", async () => {
    const s = sending();
    const storage = fakeStorage();
    const r = await rig({}, storage, { transcriber: s.transcriber });
    await r.hold(1000);
    await r.time.advance(2000);
    expect(r.dictation.state()).toEqual({ status: "transcribing", online: "openai" });
    expect(r.press("Escape")).toBe(true);
    await r.time.advance(100);
    expect(r.dictation.state()).toEqual({ status: "idle", notice: { kind: "cancelled", undoable: true } });
    expect(r.ins.inserted).toEqual([]);
    expect(r.dictation.undoCancel()).toBe(true);
    await r.time.advance(2000);
    expect(s.lives).toEqual([true, true]);
    expect(r.ins.inserted).toHaveLength(1);
    expect(storage.state.value).toMatchObject([{ online: { service: "openai" } }]);
  });

  it("keeps Undo on offer while and after a second take goes in", async () => {
    const s = sending();
    const r = await rig({}, fakeStorage(), { transcriber: s.transcriber });
    await r.hold(1000);
    await r.time.advance(2000);
    await r.hold(1000);
    await r.time.advance(2000);
    r.press("Escape");
    await r.time.advance(3000);
    expect(r.ins.inserted).toHaveLength(1);
    expect(r.dictation.state()).toEqual({ status: "idle", notice: { kind: "cancelled", undoable: true } });
    await r.time.advance(8000);
    expect(r.dictation.state()).toEqual({ status: "idle" });
    expect(r.dictation.undoCancel()).toBe(true);
  });

  it("still shows the second take's error, then Undo again", async () => {
    const s = sending();
    const r = await rig({}, fakeStorage(), { transcriber: s.transcriber });
    await r.hold(1000);
    await r.time.advance(2000);
    r.ins.state.result = { ok: false, code: "failed" };
    await r.hold(1000);
    await r.time.advance(2000);
    r.press("Escape");
    await r.time.advance(100);
    expect(r.dictation.state()).toEqual({ status: "error", code: "insert-failed" });
    await r.time.advance(4000);
    expect(r.dictation.state()).toEqual({ status: "idle", notice: { kind: "cancelled", undoable: true } });
  });

  it("finishes after cancel() (pause, turned off) and stops only for cancelSend()", async () => {
    const s = sending();
    const r = await rig({}, fakeStorage(), { transcriber: s.transcriber });
    await r.hold(1000);
    await r.time.advance(2000);
    r.dictation.cancel();
    expect(r.dictation.state()).toEqual({ status: "transcribing", online: "openai" });
    expect(r.dictation.cancelSend()).toBe(true);
    await r.time.advance(100);
    expect(r.dictation.state()).toEqual({ status: "idle", notice: { kind: "cancelled", undoable: true } });
  });

  it("is never used for a retried take", async () => {
    const s = sending();
    s.lives.push(false); // skip the hanging answer
    const r = await rig({}, fakeStorage(), { transcriber: s.transcriber });
    r.rec.state.clip = loud({ replayed: true });
    await r.hold(1000);
    await r.time.advance(2000);
    expect(s.lives).toEqual([false, false]);
  });

  it("does not press Enter when the window had to be brought back", async () => {
    const r = await rig({ keepReady: true, pressEnter: true });
    r.ins.inserter.focus = async (want) => ((r.ins.state.current = want), true);
    let answer!: () => void;
    r.stt.state.gate = new Promise<void>((done) => (answer = done));
    await r.hold(1000);
    await r.time.advance(1000);
    r.ins.state.current = target({ id: "win-2" });
    answer();
    await r.time.advance(2000);
    expect(r.ins.inserted).toHaveLength(1);
    expect(r.ins.inserted[0]).not.toHaveProperty("enter");
  });

  it("is not offered to a restored take", async () => {
    const s = sending();
    s.lives.push(false); // skip the hanging answer
    const r = await rig({}, fakeStorage(), { transcriber: s.transcriber });
    r.dictation.restore(loud());
    await r.time.advance(2000);
    expect(s.lives).toEqual([false, false]);
  });
});
