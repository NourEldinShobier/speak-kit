import { describe, expect, it } from "vite-plus/test";
import { initialSession, reduce, type Session } from "../src/session";
import type { Settings } from "../src";
import { loud, rig } from "./fakes";

const SECOND = "F9";
const two = (extra: Partial<Settings> = {}) => ({ keepReady: true, secondKey: SECOND, secondLanguage: "ar", ...extra });

/** One whole take held on `key`. */
async function take(r: Awaited<ReturnType<typeof rig>>, key?: string) {
  await r.hold(1000, key);
  await r.time.advance(2000);
}

describe("Enter after dictation in the pipeline", () => {
  it("is asked for a new dictation only when switched on", async () => {
    const on = await rig({ keepReady: true, pressEnter: true });
    await take(on);
    expect(on.ins.inserted[0]).toHaveProperty("enter", true);
    const off = await rig();
    await take(off);
    expect(off.ins.inserted[0]).not.toHaveProperty("enter");
  });

  it("is not asked when only copying", async () => {
    const r = await rig({ keepReady: true, pressEnter: true, insertMode: "copy" });
    await take(r);
    expect(r.ins.inserted[0]).not.toHaveProperty("enter");
  });

  it("is not asked for a restored take", async () => {
    const r = await rig({ keepReady: true, pressEnter: true });
    r.dictation.restore(loud());
    await r.time.advance(2000);
    expect(r.ins.inserted).toHaveLength(1);
    expect(r.ins.inserted[0]).not.toHaveProperty("enter");
  });

  it("is not asked for a replayed take", async () => {
    const r = await rig({ keepReady: true, pressEnter: true });
    r.rec.state.clip = loud({ replayed: true });
    await take(r);
    expect(r.ins.inserted).toHaveLength(1);
    expect(r.ins.inserted[0]).not.toHaveProperty("enter");
  });
});

describe("the second language per take", () => {
  it("is used by the second key only", async () => {
    const r = await rig(two({ language: "de" }));
    await take(r, SECOND);
    await take(r);
    expect(r.stt.calls.map((c) => c.language)).toEqual(["ar", "de"]);
  });

  it("records nothing when the take is refused", async () => {
    const asked: string[] = [];
    const r = await rig(two(), undefined, { refuse: (key) => (asked.push(key), key === SECOND) });
    await take(r, SECOND);
    expect(r.rec.log).toEqual([]);
    await take(r);
    expect(r.stt.calls).toHaveLength(1);
    expect(asked[0]).toBe(SECOND);
  });

  it("refuses the second key while something else owns the microphone", async () => {
    const r = await rig(two(), undefined, { micOwner: () => "Meeting" });
    r.press(SECOND);
    expect(r.dictation.state()).toMatchObject({ status: "error", code: "mic-in-use" });
    expect(r.rec.log).toEqual([]);
  });

  it("records in History the language the engine was told, also when it is not the take's own", async () => {
    const r = await rig(two());
    r.stt.state.result = { ok: true, text: "hello", language: "en" };
    await take(r, SECOND);
    await r.dictation.flush();
    expect((await r.dictation.history.list())[0]).toMatchObject({ language: "en" });
  });
});

describe("Shift alone as the shortcut", () => {
  const press = (s: Session, cfg: Parameters<typeof reduce>[2], key: string, down: boolean, at: number) => reduce(s, { type: "key", key, down, at }, cfg);
  const base = { hotkey: "ControlRight", secondKey: "", cancelKey: "Escape", mode: "hold" as const, duck: false };

  it.each([
    ["main", { ...base, hotkey: "ShiftRight" }],
    ["second", { ...base, secondKey: "ShiftRight" }],
  ])("discards a long take of the %s key when another key is pressed", (_, cfg) => {
    for (const mode of ["hold", "toggle"] as const) {
      const c = { ...cfg, mode };
      const held = press(initialSession, c, "ShiftRight", true, 0).session;
      expect(press(held, c, "KeyA", true, 5000).effects).toMatchObject([{ type: "discard-recording", why: "chord" }]);
    }
  });

  it("discards when the other dictation key is that other key", () => {
    const cfg = { ...base, hotkey: "ShiftRight", secondKey: "F9" };
    const held = press(initialSession, cfg, "ShiftRight", true, 0).session;
    expect(press(held, cfg, "F9", true, 5000).effects).toMatchObject([{ type: "discard-recording" }]);
  });

  it("leaves a long hold of another key alone", () => {
    const held = press(initialSession, base, "ControlRight", true, 0).session;
    expect(press(held, base, "KeyA", true, 5000).effects).toEqual([]);
  });
});

describe("a recorder that keeps audio on disk", () => {
  it("is told the second language when the take starts, and nothing for the main one", async () => {
    const r = await rig(two());
    const asked: (string | undefined)[] = [];
    const start = r.rec.recorder.start.bind(r.rec.recorder);
    r.rec.recorder.start = (req) => (asked.push(req.language), start(req));
    await take(r, SECOND);
    await take(r);
    expect(asked).toEqual(["ar", undefined]);
  });
});
