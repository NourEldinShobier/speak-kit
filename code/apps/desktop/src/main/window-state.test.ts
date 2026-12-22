import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fitBounds, loadState, parseState, savedWindow, trackWindow } from "./window-state";

const b = { x: 100, y: 50, width: 900, height: 640 };
const dirs: string[] = [];
const tmp = () => (dirs[dirs.length] = mkdtempSync(path.join(os.tmpdir(), "winstate-")));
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
  it("keeps bounds that are inside a display", () => expect(fitBounds(b, [area])).toEqual(b));
  it("moves and shrinks bounds that stick out of the display", () => {
    expect(fitBounds({ ...b, x: 1500, y: -20 }, [area])).toEqual({ ...b, x: 1020, y: 0 });
    expect(fitBounds({ x: -10, y: 0, width: 2600, height: 1400 }, [area])).toEqual(area);
  });
  it("drops bounds of a monitor that is gone", () => expect(fitBounds({ ...b, x: 3000 }, [area])).toBeUndefined());
  it("accepts a second display with negative coordinates", () => expect(fitBounds({ ...b, x: -1500 }, [area, { x: -1920, y: 0, width: 1920, height: 1080 }])).toBeDefined());
});

describe("trackWindow", () => {
  const make = () => {
    const state = { bounds: b, maximized: true, minimized: false, destroyed: false };
    const handlers: Record<string, () => void> = {};
    const w = {
      getNormalBounds: () => state.bounds,
      isMaximized: () => state.maximized,
      isMinimized: () => state.minimized,
      isVisible: () => true,
      isDestroyed: () => state.destroyed,
      on: (e: string, cb: () => void) => void (handlers[e] = cb),
    };
    return { w, state, handlers };
  };

  it("writes the window once, 500 ms after the last event, and loadState reads it back", async () => {
    const dir = tmp();
    await loadState(dir);
    expect(savedWindow("main")).toBeUndefined();
    vi.useFakeTimers();
    const { w, handlers } = make();
    trackWindow(w, "main");
    handlers.move!();
    handlers.resize!();
    vi.advanceTimersByTime(499);
    expect(savedWindow("main")).toBeUndefined();
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    expect(savedWindow("main")).toEqual({ bounds: b, maximized: true, visible: true });
    await loadState(dir);
    expect(savedWindow("main")).toEqual({ bounds: b, maximized: true, visible: true });
  });

  it("saves at once on close, and keeps maximized while minimized", async () => {
    await loadState(tmp());
    const { w, state, handlers } = make();
    trackWindow(w, "main");
    handlers.close!();
    Object.assign(state, { minimized: true, maximized: false });
    handlers.close!();
    expect(savedWindow("main")?.maximized).toBe(true);
  });

  it("saves nothing while untracked (setup), and keeps a maximize that is still pending", async () => {
    await loadState(tmp());
    const { w, state, handlers } = make();
    let tracked = false;
    state.maximized = false;
    trackWindow(w, "main", { tracked: () => tracked, maximizePending: () => true });
    handlers.close!();
    expect(savedWindow("main")).toBeUndefined();
    tracked = true;
    handlers.close!();
    expect(savedWindow("main")?.maximized).toBe(true);
  });
});
