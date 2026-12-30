import { describe, expect, it } from "vitest";
import { runJob, STAGE_MS, type Context, type Job } from "../src/pipeline";
import { defaultSettings } from "../src/settings";

const never = <T>() => new Promise<T>(() => {});

/** A clock whose timers fire only when the test advances it. */
function fakeClock() {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => now,
    after: (ms: number, fn: () => void) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return () => void timers.splice(timers.indexOf(t) >>> 0, 1);
    },
    advance(ms: number) {
      now += ms;
      for (const t of timers.filter((x) => x.at <= now)) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
    },
  };
}

describe("key-up to paste latency", () => {
  it("pastes without waiting for the history write", async () => {
    const clock = fakeClock();
    const pasted: string[] = [];
    let bg: Promise<void> | undefined;
    const ctx = {
      deps: {
        clock,
        transcriber: { transcribe: async () => ({ ok: true as const, text: "hello" }) },
        inserter: { target: async () => ({ id: "w", exe: "a.exe" }), insert: async ({ text }: { text: string }) => (pasted.push(text), { ok: true as const }) },
      },
      history: { add: () => never<string>() },
      settings: { ...defaultSettings, smartSpacing: false },
      inserting() {},
      rewriting: () => ({ signal: new AbortController().signal, end() {} }),
      background: (w: Promise<void>) => void (bg = w),
    } as unknown as Context;
    const job: Job = { clip: Promise.resolve({ pcm: new Float32Array(16000).fill(0.5), sampleRate: 16000, peak: 0.5 } as never), target: Promise.resolve({ id: "w", exe: "a.exe" } as never) };
    const out = await runJob(ctx, job);
    expect(out).toEqual({ notice: { kind: "inserted" } });
    expect(pasted).toHaveLength(1);
    expect(bg).toBeDefined();
    clock.advance(STAGE_MS); // the stalled history write gives up on its own deadline
    await bg;
  });

  it("an inserter that throws gives insert-failed and still saves the text", async () => {
    const clock = fakeClock();
    const saved: string[] = [];
    const ctx = {
      deps: {
        clock,
        transcriber: { transcribe: async () => ({ ok: true as const, text: "hello" }) },
        inserter: {
          target: async () => ({ id: "w", exe: "a.exe" }),
          insert: async () => {
            throw new Error("boom");
          },
        },
      },
      history: { add: async (e: { text: string }) => (saved.push(e.text), "id") },
      settings: { ...defaultSettings, smartSpacing: false },
      inserting() {},
      rewriting: () => ({ signal: new AbortController().signal, end() {} }),
    } as unknown as Context;
    const job: Job = { clip: Promise.resolve({ pcm: new Float32Array(16000).fill(0.5), sampleRate: 16000, peak: 0.5 } as never), target: Promise.resolve({ id: "w", exe: "a.exe" } as never) };
    expect(await runJob(ctx, job)).toEqual({ error: "insert-failed" });
    expect(saved).toHaveLength(1);
  });
});
