import { describe, expect, it } from "vite-plus/test";
import { MicState, METER_LEASE_MS } from "./mic-state";

function rig(enabled = true, granted = true) {
  const shown = { on: true };
  const setup = { on: true };
  const calls: boolean[] = [];
  const closed = { n: 0 };
  const timers: { ms: number; fn: () => void; live: boolean }[] = [];
  const state = new MicState(true, () => ({ devices: async () => undefined, configure: async (meter) => void calls.push(meter), close: () => void closed.n++ }), {
    enabled: () => enabled,
    windowShown: () => shown.on,
    micGranted: () => granted,
    setup: () => setup.on,
    after: (ms, fn) => {
      const t = { ms, fn, live: true };
      timers.push(t);
      return () => (t.live = false);
    },
  });
  return { state, shown, setup, calls, closed, timers, fire: () => timers.filter((t) => t.live).forEach((t) => t.fn()) };
}

describe("MicState meter", () => {
  it("opens the microphone for the meter once, however often the page renews", async () => {
    const r = rig();
    await r.state.setMeter(true);
    await r.state.setMeter(true);
    await r.state.setMeter(true);
    expect(r.calls).toEqual([true]);
    expect(r.state.meter).toBe(true);
  });

  it("with dictation off (setup) opens the meter on its own and closes the window on release", async () => {
    const r = rig(false);
    await r.state.setMeter(true);
    expect(r.calls).toEqual([true]);
    expect(r.state.meter).toBe(true);
    await r.state.setMeter(false);
    expect(r.calls).toEqual([true, false]);
    expect(r.closed.n).toBe(1);
  });

  it("with dictation off, opens nothing before the system grants the microphone (macOS)", async () => {
    const r = rig(false, false);
    await r.state.setMeter(true);
    expect(r.calls).toEqual([]);
    expect(r.state.meter).toBe(false);
    expect(r.timers).toEqual([]);
  });

  it("releases a meter left on when setup ends with dictation off", async () => {
    const r = rig(false);
    await r.state.setMeter(true);
    r.setup.on = false;
    await r.state.setMeter(true);
    expect(r.state.meter).toBe(false);
    expect(r.closed.n).toBe(1);
  });

  it("keeps the window when dictation is on", async () => {
    const r = rig();
    await r.state.setMeter(true);
    await r.state.setMeter(false);
    expect(r.closed.n).toBe(0);
  });

  it("does nothing while the window is hidden or minimized, however the page renews", async () => {
    const r = rig();
    r.shown.on = false;
    await r.state.setMeter(true);
    expect(r.calls).toEqual([]);
    expect(r.state.meter).toBe(false);
  });

  it("switches the meter off when the page stops renewing it (hidden, reloaded or crashed)", async () => {
    const r = rig();
    await r.state.setMeter(true);
    expect(r.timers.at(-1)?.ms).toBe(METER_LEASE_MS);
    r.fire();
    await Promise.resolve();
    expect(r.calls).toEqual([true, false]);
    expect(r.state.meter).toBe(false);
  });

  it("a renewal restarts the lease and an explicit off cancels it", async () => {
    const r = rig();
    await r.state.setMeter(true);
    await r.state.setMeter(true);
    expect(r.timers.filter((t) => t.live)).toHaveLength(1);
    await r.state.setMeter(false);
    expect(r.timers.filter((t) => t.live)).toHaveLength(0);
    expect(r.calls).toEqual([true, false]);
  });

  it("reset (dictation turned off) drops the meter without touching the closed window", async () => {
    const r = rig();
    await r.state.setMeter(true);
    r.state.reset();
    expect(r.state.meter).toBe(false);
    expect(r.calls).toEqual([true]);
    await r.state.setMeter(true);
    expect(r.calls).toEqual([true, true]);
  });

  it("refresh sends the current meter state", async () => {
    const r = rig();
    await r.state.refresh();
    await r.state.setMeter(true);
    await r.state.refresh();
    expect(r.calls).toEqual([false, true, true]);
  });
});

describe("MicState list", () => {
  it("asks the microphone window for the inputs only while dictation is on", async () => {
    let asked = 0;
    const mk = (on: boolean) =>
      new MicState(true, () => ({ devices: async () => void asked++, configure: async () => undefined, close: () => undefined }), {
        enabled: () => on,
        windowShown: () => true,
        micGranted: () => true,
        setup: () => true,
        after: () => () => undefined,
      });
    await mk(false).list();
    expect(asked).toBe(0);
    await mk(true).list();
    expect(asked).toBe(1);
  });
});

describe("MicState events", () => {
  it("ends on 'back' after a reconnect: reopening, opened, then the reopener's own recovered report", () => {
    const r = rig();
    r.state.handle({ type: "reopening", attempt: 1 });
    expect(r.state.status).toEqual({ kind: "reconnecting", attempt: 1 });
    r.state.handle({ type: "opened", label: "Blue Yeti", bluetooth: false });
    expect(r.state.status).toEqual({ kind: "back", label: "Blue Yeti" });
  });
});
