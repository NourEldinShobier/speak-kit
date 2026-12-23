import { describe, expect, it } from "vitest";
import { initialSession, reduce, type Session } from "./session";

const cfg = { hotkey: "A", secondKey: "B", cancelKey: "Escape", mode: "hold" as const, duck: false };
const press = (s: Session, key: string, down: boolean, at: number) => reduce(s, { type: "key", key, down, at }, cfg);

describe("the second dictation shortcut", () => {
  it("records while held, like the main one", () => {
    const down = press(initialSession, "B", true, 0);
    expect(down.effects).toMatchObject([{ type: "start-recording" }]);
    expect(press(down.session, "B", false, 1000).effects).toMatchObject([{ type: "finish-recording" }]);
  });

  it("locks on a double tap, and a tap of the other key does not complete it", () => {
    const tap = press(press(initialSession, "A", true, 0).session, "A", false, 100).session;
    const other = press(press(tap, "B", true, 200).session, "B", false, 250);
    expect(other.session.capture.kind).toBe("armed");
    const same = press(press(tap, "A", true, 200).session, "A", false, 250);
    expect(same.session.capture.kind).toBe("locked");
  });

  it("is ignored while the main one records", () => {
    const held = press(initialSession, "A", true, 0).session;
    const step = press(held, "B", true, 50);
    expect(step.effects).toEqual([]);
    expect(step.session).toBe(held);
  });

  it("can be cancelled", () => {
    const step = reduce(press(initialSession, "B", true, 0).session, { type: "cancel" }, cfg);
    expect(step.effects).toMatchObject([{ type: "discard-recording", cancelled: true }]);
  });

  it("is discarded by another key, and a release after that means nothing", () => {
    const step = press(press(initialSession, "B", true, 0).session, "X", true, 100);
    expect(step.effects).toMatchObject([{ type: "discard-recording", why: "chord" }]);
    expect(press(step.session, "B", false, 200).effects).toEqual([]);
  });

  it("does nothing when unset", () => {
    expect(reduce(initialSession, { type: "key", key: "B", down: true, at: 0 }, { ...cfg, secondKey: "" }).effects).toEqual([]);
  });
});
