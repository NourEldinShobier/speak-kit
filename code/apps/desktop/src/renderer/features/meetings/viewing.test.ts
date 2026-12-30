import { describe, expect, it } from "vite-plus/test";
import { hidesReady } from "./viewing";

describe("the meeting-ready toast", () => {
  it("stays away from its meeting, the Meetings list and the menu sheet only", () => {
    expect(["sheet", "list", "meeting-1"].map((v) => hidesReady(v, "meeting-1"))).toEqual([true, true, true]);
    expect([null, "meeting-2", "recording"].map((v) => hidesReady(v, "meeting-1"))).toEqual([false, false, false]);
  });
});
