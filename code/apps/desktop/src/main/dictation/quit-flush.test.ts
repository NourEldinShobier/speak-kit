import { describe, expect, it, vi } from "vitest";
import { flushBeforeQuit } from "./quit-flush";

describe("flushBeforeQuit", () => {
  it("stops the quit, resumes only after the last dictation is saved", async () => {
    let save!: () => void;
    const flush = vi.fn(() => new Promise<void>((r) => (save = r)));
    const [event, resume] = [{ preventDefault: vi.fn() }, vi.fn()];
    flushBeforeQuit(event, { flush, resume, warn: vi.fn() });
    expect(event.preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    expect(resume).not.toHaveBeenCalled();
    save();
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(1));
  });

  it("resumes after the limit when the save hangs", async () => {
    vi.useFakeTimers();
    const resume = vi.fn();
    flushBeforeQuit({ preventDefault: vi.fn() }, { flush: () => new Promise<void>(() => undefined), resume, warn: vi.fn(), limitMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    expect(resume).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("logs a failed flush and still resumes", async () => {
    const [resume, warn] = [vi.fn(), vi.fn()];
    flushBeforeQuit({ preventDefault: vi.fn() }, { flush: () => Promise.reject(new Error("disk")), resume, warn });
    await vi.waitFor(() => expect(resume).toHaveBeenCalled());
    expect(warn).toHaveBeenCalledWith("dictation flush on quit failed", "Error: disk");
  });

  it("still resumes when flush throws synchronously", async () => {
    const [resume, warn] = [vi.fn(), vi.fn()];
    flushBeforeQuit(
      { preventDefault: vi.fn() },
      {
        flush: () => {
          throw new Error("sync");
        },
        resume,
        warn,
      },
    );
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(1));
    expect(warn).toHaveBeenCalled();
  });

  it("resumes after the quit event handler has returned, not inside it", async () => {
    const resume = vi.fn();
    flushBeforeQuit({ preventDefault: vi.fn() }, { flush: () => Promise.resolve(), resume, warn: vi.fn() });
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).not.toHaveBeenCalled(); // a quit asked inside will-quit is ignored by Electron
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(1));
  });
});
