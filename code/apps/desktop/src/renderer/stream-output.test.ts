import { describe, expect, it, vi } from "vite-plus/test";
import { toStreamOutput } from "./stream-output";

describe("toStreamOutput", () => {
  it("starts the element on the context's stream at once and passes the context calls through", async () => {
    const stream = {};
    const ctx = { currentTime: 3, createMediaStreamDestination: () => ({ stream }), suspend: vi.fn(async () => {}), resume: vi.fn(async () => {}), createBuffer: vi.fn(() => "b"), createBufferSource: vi.fn(() => "s") };
    const output = { srcObject: null as unknown, play: vi.fn(async () => {}) };
    const out = toStreamOutput(ctx as never, output as never);
    expect(output.srcObject).toBe(stream);
    expect(output.play).toHaveBeenCalledTimes(1);
    expect(out.currentTime).toBe(3);
    await out.suspend();
    await out.resume();
    expect([ctx.suspend, ctx.resume].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    expect(out.createBuffer(1, 2, 3)).toBe("b");
    expect(out.createBufferSource()).toBe("s");
  });

  it("reports an element that cannot play instead of swallowing it", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = { createMediaStreamDestination: () => ({ stream: {} }) };
    toStreamOutput(ctx as never, { srcObject: null, play: () => Promise.reject(new Error("blocked")) } as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
