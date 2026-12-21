import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fitBounds, listenDevReload, loadState, parseState, savedWindow, stateWritten, trackWindow } from "./dev-state";

const b = { x: 100, y: 50, width: 900, height: 640 };
const dirs: string[] = [];
const tmp = () => (dirs[dirs.length] = mkdtempSync(path.join(os.tmpdir(), "devstate-")));
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("parseState", () => {
  it("keeps well-formed windows and defaults the flags", () => {
    expect(parseState({ main: { bounds: b, maximized: true, visible: false }, tray: { bounds: b } })).toEqual({
      main: { bounds: b, maximized: true, visible: false },
      tray: { bounds: b, maximized: false, visible: true },
    });
  });

  it("drops malformed entries", () => {
    expect(parseState({ main: { bounds: { ...b, width: 0 } }, tray: { bounds: { x: "1" } }, x: null })).toEqual({});
    expect(parseState(null)).toEqual({});
  });
});

describe("fitBounds", () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  it("keeps bounds that overlap a display", () => expect(fitBounds(b, [area])).toBe(b));
  it("drops bounds of a monitor that is gone", () => expect(fitBounds({ ...b, x: 3000 }, [area])).toBeUndefined());
  it("accepts a second display with negative coordinates", () => expect(fitBounds({ ...b, x: -1500 }, [area, { x: -1920, y: 0, width: 1920, height: 1080 }])).toBeDefined());
});

describe("trackWindow", () => {
  it("writes the window once, 200 ms after the last event, and loadState reads it back", async () => {
    vi.useFakeTimers();
    const dir = tmp();
    await loadState(dir);
    expect(savedWindow("main")).toBeUndefined();
    const handlers: Record<string, () => void> = {};
    const w = { getNormalBounds: () => b, isMaximized: () => true, isVisible: () => true, isDestroyed: () => false, on: (e: string, cb: () => void) => void (handlers[e] = cb) };
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    trackWindow(w, "main");
    handlers.move!();
    handlers.resize!();
    vi.advanceTimersByTime(199);
    expect(savedWindow("main")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    expect(savedWindow("main")).toEqual({ bounds: b, maximized: true, visible: true });
    await stateWritten(); // wait for the write itself: polling a file that is still being written made this test depend on how busy the machine was
    await loadState(dir);
    expect(savedWindow("main")).toEqual({ bounds: b, maximized: true, visible: true });
  });
});

describe("listenDevReload", () => {
  it("reloads every window on a reload message only", () => {
    const reload = vi.fn();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    listenDevReload(() => [{ webContents: { reload } }, { webContents: { reload } }]);
    process.emit("message", "other", undefined);
    expect(reload).not.toHaveBeenCalled();
    process.emit("message", "reload", undefined);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
