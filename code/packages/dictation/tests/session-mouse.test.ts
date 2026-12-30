import { describe, expect, it } from "vite-plus/test";
import { initialSession, reduce, type Session } from "../src/session";

type Cfg = Parameters<typeof reduce>[2];
const M = "logi:0x00c3";
const cfg = (o: Partial<Cfg> = {}): Cfg => ({ hotkey: M, cancelKey: "Esc", mode: "hold", duck: false, ...o });
const press = (s: Session, c: Cfg, down: boolean, at: number, key = M) => reduce(s, { type: "key", key, down, at }, c);
const types = (r: { effects: { type: string }[] }) => r.effects.map((e) => e.type);

describe("mouse button mode", () => {
  it("toggle (default): a quick click keeps recording, a second click finishes", () => {
    const c = cfg(); // mode hold for keys, mouseMode absent = toggle
    let r = press(initialSession, c, true, 0);
    expect(types(r)).toEqual(["start-recording"]);
    r = press(r.session, c, false, 40);
    expect(types(r)).toEqual([]);
    r = press(r.session, c, true, 5000);
    expect(types(r)).toEqual(["finish-recording"]);
  });

  it("toggle: a 2 s hold then release keeps recording", () => {
    const c = cfg({ mouseMode: "toggle" });
    let r = press(initialSession, c, true, 0);
    r = press(r.session, c, false, 2000);
    expect(types(r)).toEqual([]);
    expect(r.session.capture.kind).toBe("toggle");
  });

  it("hold: 1500 ms hold finishes with a result path on release", () => {
    const c = cfg({ mouseMode: "hold" });
    let r = press(initialSession, c, true, 0);
    r = press(r.session, c, false, 1500);
    expect(types(r)).toEqual(["finish-recording"]);
  });

  it("hold: a very quick click is discarded silently (no finish, so no result message)", () => {
    const c = cfg({ mouseMode: "hold" });
    let r = press(initialSession, c, true, 0);
    r = press(r.session, c, false, 100);
    expect(types(r)).toEqual(["discard-recording"]);
  });

  it("the keyboard shortcut still follows `mode`", () => {
    const c = cfg({ hotkey: "H", mode: "toggle", mouseMode: "hold" });
    let r = press(initialSession, c, true, 0, "H");
    r = press(r.session, c, false, 40, "H");
    expect(r.session.capture.kind).toBe("toggle");
  });
});
