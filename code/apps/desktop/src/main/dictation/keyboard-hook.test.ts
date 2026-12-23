import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createKeyboardHook, stallMessage, type HookBackend, type HookKey, type Stall } from "./keyboard-hook";
import { VK, type HotkeyEvent } from "./types";

const MARKER = 0x53504b54;
const INJECTED = 0x10;
const F9 = 0x78;

function setup(opts: { refuse?: boolean; pollMs?: number } = {}) {
  let onKey: ((k: HookKey) => boolean) | null = null;
  let onFault: ((e: unknown) => void) | null = null;
  let installs = 0;
  let removed = 0;
  const down = new Set<number>();
  const backend: HookBackend = {
    install(k, f) {
      if (opts.refuse) throw new Error("refused");
      installs++;
      onKey = k;
      onFault = f;
      return { uninstall: () => void removed++ };
    },
    keyIsDown: (vk) => down.has(vk),
  };
  let clock = 1000;
  const hook = createKeyboardHook(backend, { marker: MARKER, pollMs: opts.pollMs ?? 100, stallMs: 250, now: () => clock });
  const events: HotkeyEvent[] = [];
  const faults: unknown[] = [];
  const handlers = { onEvent: (e: HotkeyEvent) => void events.push(e), onFault: (e: unknown) => void faults.push(e) };
  const stroke = (vk: number, isDown: boolean, flags = 0, extra = 0) => onKey!({ vk, down: isDown, flags, extra });
  return {
    hook,
    handlers,
    events,
    faults,
    stroke,
    down,
    stats: () => ({ installs, removed }),
    fault: (e: unknown) => onFault!(e),
    advanceClock: (ms: number) => (clock += ms),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("keyboard hook", () => {
  it("answers swallow or pass at once and delivers events on a later turn", async () => {
    const t = setup();
    expect(t.hook.start({ keys: [F9] }, t.handlers)).toEqual({ ok: true });
    expect(t.stroke(F9, true)).toBe(true);
    expect(t.stroke(0x41, true)).toBe(false);
    expect(t.events).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "other", vk: 0x41 }]);
    expect(t.stroke(F9, false)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events.at(-1)).toEqual({ kind: "up" });
  });

  it("lets a modifier hotkey reach the app, so Right Ctrl shortcuts keep working", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    expect(t.stroke(VK.rightCtrl, true)).toBe(false);
    expect(t.stroke(0x43, true)).toBe(false);
    expect(t.stroke(VK.rightCtrl, false)).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "other", vk: 0x43 }, { kind: "up" }]);
  });

  it("ignores key events this app injected itself, but not other programs' injected keys", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    expect(t.stroke(VK.rightCtrl, true, INJECTED, MARKER)).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events).toEqual([]);
    t.hook.stop();
    t.hook.start({ keys: [F9] }, t.handlers);
    expect(t.stroke(F9, true, INJECTED, MARKER)).toBe(false);
    expect(t.stroke(F9, true, INJECTED, 0)).toBe(true);
  });

  it("reports a refused hook and a second start", () => {
    expect(setup({ refuse: true }).hook.start({ keys: [VK.rightCtrl] }, { onEvent: () => {} })).toEqual({ ok: false, reason: "hook-failed" });
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    expect(t.hook.start({ keys: [VK.rightCtrl] }, t.handlers)).toEqual({ ok: false, reason: "already-running" });
  });

  it("stop removes the hook once and drops events that were still queued", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    t.stroke(VK.rightCtrl, true);
    t.hook.stop();
    t.hook.stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(t.stats().removed).toBe(1);
    expect(t.events).toEqual([]);
    expect(t.hook.active).toBe(false);
  });

  it("goes inactive when the hook reports a fault, tells the caller once, and can start again", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    const boom = new Error("callback threw");
    t.fault(boom);
    expect(t.faults).toEqual([boom]);
    expect(t.hook.active).toBe(false);
    expect(t.hook.start({ keys: [VK.rightCtrl] }, t.handlers)).toEqual({ ok: true });
    expect(t.stats().installs).toBe(2);
  });

  it("applies grab before start and while running", async () => {
    const t = setup();
    t.hook.grab([VK.escape]);
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    expect(t.stroke(VK.escape, true)).toBe(true);
    t.hook.grab([]);
    expect(t.stroke(VK.escape, false)).toBe(true);
    expect(t.stroke(VK.escape, true)).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events).toEqual([{ kind: "grabbed", vk: VK.escape }]);
  });
});

describe("safety timer", () => {
  it("releases a chord key that is up on the keyboard although the hook never saw the release", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.leftCtrl, VK.space] }, t.handlers);
    t.stroke(VK.leftCtrl, true);
    t.stroke(VK.space, true);
    t.down.add(VK.leftCtrl);
    await vi.advanceTimersByTimeAsync(100);
    expect(t.events).toEqual([{ kind: "down" }]);
    t.down.delete(VK.leftCtrl);
    await vi.advanceTimersByTimeAsync(101);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "up" }]);
    await vi.advanceTimersByTimeAsync(500);
    expect(t.events).toHaveLength(2);
  });

  it("does not treat a swallowed key as stuck, because the system never records it as down", async () => {
    const t = setup();
    t.hook.start({ keys: [F9] }, t.handlers);
    t.stroke(F9, true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.events).toEqual([{ kind: "down" }]);
  });

  it("releases a modifier hotkey that is up on the keyboard although the hook never saw the release", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.rightCtrl] }, t.handlers);
    t.stroke(VK.rightCtrl, true);
    t.down.add(VK.rightCtrl);
    await vi.advanceTimersByTimeAsync(100);
    expect(t.events).toEqual([{ kind: "down" }]);
    t.down.delete(VK.rightCtrl);
    await vi.advanceTimersByTimeAsync(101);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "up" }]);
  });

  it("reinstalls the hook after the event loop was blocked longer than the stall limit, and reports up for a chord whose release may have been lost", async () => {
    const t = setup();
    t.hook.start({ keys: [F9] }, t.handlers);
    t.stroke(F9, true);
    await vi.advanceTimersByTimeAsync(100);
    expect(t.stats()).toEqual({ installs: 1, removed: 0 });
    t.advanceClock(600);
    await vi.advanceTimersByTimeAsync(101);
    expect(t.stats()).toEqual({ installs: 2, removed: 1 });
    expect(t.events).toEqual([{ kind: "down" }, { kind: "up" }]);
    t.advanceClock(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(t.stats()).toEqual({ installs: 2, removed: 1 });
    expect(t.stroke(F9, true)).toBe(true);
  });

  it("keeps a chord active across a stall while its visible key is still down on the keyboard, and ends it when that key is released", async () => {
    const t = setup();
    t.hook.start({ keys: [VK.leftCtrl, VK.space] }, t.handlers);
    t.stroke(VK.leftCtrl, true);
    t.stroke(VK.space, true);
    t.down.add(VK.leftCtrl);
    await vi.advanceTimersByTimeAsync(100);
    t.advanceClock(600);
    await vi.advanceTimersByTimeAsync(101);
    expect(t.stats()).toEqual({ installs: 2, removed: 1 });
    expect(t.events).toEqual([{ kind: "down" }]);
    t.down.delete(VK.leftCtrl);
    await vi.advanceTimersByTimeAsync(101);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "up" }]);
  });

  it.each([
    { held: "released", keys: [F9], stillDown: [], text: "held key released" },
    { held: "kept", keys: [VK.leftCtrl, VK.space], stillDown: [VK.leftCtrl], text: "held key kept" },
    { held: "none", keys: [F9], stillDown: null, text: "no key was held" },
  ])("reports the timings of a stall and words the $held case", async ({ held, keys, stillDown, text }) => {
    let onKey: ((k: HookKey) => boolean) | null = null;
    const down = new Set<number>(stillDown ?? []);
    const backend: HookBackend = { install: (k) => ((onKey = k), { uninstall: () => {} }), keyIsDown: (vk) => down.has(vk) };
    let clock = 1000;
    let steady = 50;
    let cpu = 7;
    const stalls: [number, Stall][] = [];
    const hook = createKeyboardHook(backend, { marker: MARKER, now: () => clock, steadyNow: () => steady, cpuMs: () => cpu, onStall: (gap, s) => void stalls.push([gap, s]) });
    hook.start({ keys }, { onEvent: () => {} });
    if (stillDown) for (const vk of keys) onKey!({ vk, down: true, flags: 0, extra: 0 });
    clock += 100;
    steady += 100;
    cpu += 40;
    await vi.advanceTimersByTimeAsync(100);
    clock += 600;
    steady += 590;
    cpu += 12;
    await vi.advanceTimersByTimeAsync(100);
    expect(stalls).toEqual([[600, { steadyMs: 590, cpuMs: 12, held }]]);
    expect(stallMessage(...stalls[0]!)).toBe(`event loop blocked 600 ms (steady clock 590 ms, cpu 12 ms); the hook was installed again; ${text}`);
    hook.stop();
  });

  it("resync reports up for a chord that was down and forgets it", async () => {
    const t = setup();
    t.hook.start({ keys: [F9] }, t.handlers);
    t.stroke(F9, true);
    t.hook.resync();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events).toEqual([{ kind: "down" }, { kind: "up" }]);
    expect(t.stroke(F9, true)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.events.at(-1)).toEqual({ kind: "down" });
  });
});

describe("foreground re-arm", () => {
  it("installs the hook again when the foreground window changes, and once more 300 ms later", () => {
    let fg = "a";
    let installs = 0;
    const backend: HookBackend = { install: () => (installs++, { uninstall: () => {} }), keyIsDown: () => false, foregroundId: () => fg };
    let clock = 1000;
    const hook = createKeyboardHook(backend, { marker: MARKER, pollMs: 100, stallMs: 250, now: () => clock });
    hook.start({ keys: [F9] }, { onEvent: () => {}, onFault: () => {} });
    expect(installs).toBe(1);
    clock += 100;
    vi.advanceTimersByTime(100);
    expect(installs).toBe(1);
    fg = "b";
    clock += 100;
    vi.advanceTimersByTime(100);
    expect(installs).toBe(2);
    for (let i = 0; i < 3; i++) {
      clock += 100;
      vi.advanceTimersByTime(100);
    }
    expect(installs).toBe(3);
    hook.stop();
  });
  it("does not install again while the chord is held, only after its release", () => {
    let fg = "a";
    let installs = 0;
    let onKey: ((k: HookKey) => boolean) | null = null;
    const down = new Set<number>();
    const backend: HookBackend = { install: (k) => ((onKey = k), installs++, { uninstall: () => {} }), keyIsDown: (vk) => down.has(vk), foregroundId: () => fg };
    let clock = 1000;
    const hook = createKeyboardHook(backend, { marker: MARKER, pollMs: 100, stallMs: 250, now: () => clock });
    hook.start({ keys: [F9] }, { onEvent: () => {}, onFault: () => {} });
    down.add(F9);
    onKey!({ vk: F9, down: true, flags: 0, extra: 0 });
    fg = "b";
    for (let i = 0; i < 3; i++) {
      clock += 100;
      vi.advanceTimersByTime(100);
    }
    expect(installs).toBe(1);
    down.delete(F9);
    onKey!({ vk: F9, down: false, flags: 0, extra: 0 });
    clock += 100;
    vi.advanceTimersByTime(100);
    expect(installs).toBe(2);
    hook.stop();
  });
});
