import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Segment } from "@speakkit/transcripts";
import "../../../shared/i18n/packs/meetings";
import { translate, type StringKey } from "../../../shared/i18n";
import { startPlayback } from "./meeting-player";
import { keepLines, lineAt, longLength, textProgress, textState } from "./transcript-model";
const line = (start: number, text = `line ${start}`): Segment => ({ start, end: start + 1, text, speaker: "you" });

describe("the lines of a transcript", () => {
  it("finds the line that is heard", () => {
    const lines = [line(4), line(11), line(19)];
    expect([0, 4, 10.9, 11, 500].map((sec) => lineAt(lines, sec))).toEqual([-1, 0, 0, 1, 2]);
    expect(lineAt([], 3)).toBe(-1);
  });
  it("keeps the lines that did not change", () => {
    const old = [line(4), line(11)];
    expect(keepLines(old, [line(4), line(11)])).toBe(old);
    const edited = keepLines(old, [line(4), line(11, "new words")]);
    expect(edited[0]).toBe(old[0]);
    expect(edited[1]!.text).toBe("new words");
    expect(keepLines(old, [line(4)])).toEqual([line(4)]);
  });
  it("has the states of the list", () => {
    expect(textState({ status: "done" })).toBe("ready");
    expect(textState({ status: "queued", queued: 0 })).toBe("making");
    expect(textState({ status: "queued", queued: 1 })).toBe("waiting");
    expect(textState({ status: "interrupted" })).toBe("failed");
    expect(textProgress({ chunksDone: 2, chunksTotal: 5 })).toBe(40);
    expect(textProgress({ chunksDone: 0, chunksTotal: 0 })).toBe(0);
  });
  it("writes the length in words", () => {
    const t = (key: StringKey, vars?: Readonly<Record<string, string | number>>) => translate("en", key, vars);
    expect([24 * 60, 60 * 60, 108 * 60, 61 * 60].map((s) => longLength(s, t))).toEqual(["24 minutes", "1 hour", "1 hour 48 minutes", "1 hour 1 minute"]);
  });
});

describe("playing a meeting", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  function fakeContext() {
    const started: number[] = [];
    const begin = Date.now();
    const ctx = {
      closed: false,
      get currentTime() {
        return (Date.now() - begin) / 1000;
      },
      createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
      createBufferSource: () => ({ connect: () => {}, start: (at: number) => void started.push(at) }),
      resume: async () => {},
      close: async () => void (ctx.closed = true),
    };
    return { ctx, started };
  }
  it("goes from chunk to chunk without a gap, then ends", async () => {
    const { ctx, started } = fakeContext();
    const asked: number[] = [];
    const times: number[] = [];
    const end = vi.fn();
    const chunk = async (from: number) => (asked.push(from), new Int16Array((asked.length === 1 ? 30 : 10) * 16_000));
    startPlayback(41, { chunk, onTime: (s) => times.push(s), onEnd: end }, ctx as unknown as AudioContext);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual([41]);
    expect(times.at(-1)).toBeCloseTo(51, 0);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(asked).toEqual([41, 71]);
    expect(started[1]! - started[0]!).toBeCloseTo(30);
    expect(times.at(-1)).toBeCloseTo(76, 0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(end).toHaveBeenCalledTimes(1);
    expect(ctx.closed).toBe(true);
  });
  it("stops at once and drops a chunk that comes late", async () => {
    const { ctx, started } = fakeContext();
    const end = vi.fn();
    const stop = startPlayback(0, { chunk: async () => new Int16Array(16_000), onTime: () => {}, onEnd: end }, ctx as unknown as AudioContext);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(started).toEqual([]);
    expect(end).not.toHaveBeenCalled();
    expect(ctx.closed).toBe(true);
  });
  it("ends when there is no audio", async () => {
    const end = vi.fn();
    startPlayback(0, { chunk: async () => null, onTime: () => {}, onEnd: end }, fakeContext().ctx as unknown as AudioContext);
    await vi.advanceTimersByTimeAsync(300);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
