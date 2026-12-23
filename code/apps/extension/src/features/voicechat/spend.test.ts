import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Spend } from "./spend";

function setup(cap: number, playing = false) {
  const log: string[] = [];
  return { log, spend: new Spend(cap, { playing: () => playing, warn: () => log.push("warn"), end: () => log.push("end") }) };
}
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("Spend", () => {
  it("reports the cost only once something was billed", () => {
    const { spend } = setup(0.5);
    const link = spend.link();
    expect(spend.usage()).toBeUndefined();
    link(0.02);
    link(0.05); // what the connection has cost so far, not a difference
    expect(spend.usage()).toEqual({ costUsd: 0.05 });
  });

  it("warns once at the report that reaches the cap, then ends: soon when nothing plays", () => {
    const { spend, log } = setup(0.04);
    const link = spend.link();
    link(0.039);
    expect(log).toEqual([]);
    link(0.041);
    link(0.05);
    expect(log).toEqual(["warn"]);
    expect(spend.usage()).toEqual({ costUsd: 0.05, capped: true });
    vi.advanceTimersByTime(3999);
    expect(log).toEqual(["warn"]);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(["warn", "end"]);
  });

  it("gives a playing answer time to finish: the end follows the audio, with a longer fallback", () => {
    const a = setup(0.04, true);
    a.spend.link()(0.05);
    vi.advanceTimersByTime(24_999);
    a.spend.audioStopped();
    vi.advanceTimersByTime(1499);
    expect(a.log).toEqual(["warn"]);
    vi.advanceTimersByTime(1);
    expect(a.log).toEqual(["warn", "end"]);

    const b = setup(0.04, true);
    b.spend.link()(0.05);
    vi.advanceTimersByTime(25_000);
    expect(b.log).toEqual(["warn", "end"]);
  });

  it("adds up every connection, so a reconnect never starts the count again", () => {
    const { spend, log } = setup(0.5);
    spend.link()(0.3);
    const second = spend.link();
    second(0.1);
    expect(log).toEqual([]);
    second(0.21);
    expect(log).toEqual(["warn"]);
    expect(spend.usd).toBeCloseTo(0.51, 9);
  });

  it("does nothing under the cap, and stop cancels a pending end", () => {
    const a = setup(0.5);
    a.spend.link()(0.1);
    a.spend.audioStopped();
    const b = setup(0.04);
    b.spend.link()(0.05);
    b.spend.stop();
    vi.advanceTimersByTime(60_000);
    expect([a.log, b.log]).toEqual([[], ["warn"]]);
  });
});
