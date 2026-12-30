import { describe, expect, it, vi } from "vite-plus/test";
import { sessionAnchor, silentWav } from "./session-anchor";

describe("silentWav", () => {
  it("is a one-second 8 kHz mono 8-bit file of zero level", () => {
    const w = silentWav();
    const dv = new DataView(w.buffer);
    expect(String.fromCharCode(...w.subarray(0, 4), ...w.subarray(8, 12))).toBe("RIFFWAVE");
    expect(dv.getUint32(24, true)).toBe(8000);
    expect(dv.getUint16(34, true)).toBe(8);
    expect(dv.getUint32(40, true)).toBe(8000);
    expect(w.length).toBe(44 + 8000);
    expect(new Set(w.subarray(44))).toEqual(new Set([128]));
  });
});

describe("sessionAnchor", () => {
  it("loops the file and follows the reading", () => {
    const el = { src: "", loop: false, play: vi.fn(async () => {}), pause: vi.fn() };
    const set = sessionAnchor(el as never, "blob:x");
    expect([el.src, el.loop]).toEqual(["blob:x", true]);
    set(true);
    set(false);
    expect([el.play.mock.calls.length, el.pause.mock.calls.length]).toEqual([1, 1]);
  });

  it("reports an element that cannot play", async () => {
    const logEvent = vi.fn(async () => {});
    vi.stubGlobal("window", { speakkit: { logEvent } });
    sessionAnchor({ play: () => Promise.reject(new Error("blocked")) } as never, "blob:x")(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({ message: "blocked" }));
    vi.unstubAllGlobals();
  });
});
