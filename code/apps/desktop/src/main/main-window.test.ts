import { describe, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({
  dock: [] as string[],
  on: {} as Record<string, (e: { preventDefault(): void }) => void>,
  opts: undefined as Record<string, unknown> | undefined,
  bg: [] as string[],
  overlay: [] as number[],
  mins: [] as [number, number][],
  sent: [] as unknown[],
}));
vi.mock("electron", () => ({
  app: {
    dock: { hide: () => h.dock.push("hide"), show: () => (h.dock.push("show"), Promise.resolve()) },
    quit: () => {},
  },
}));
vi.mock("./secure-window", () => ({
  createSecureWindow: (o: Record<string, unknown>) => (
    (h.opts = o),
    {
      on: (name: string, fn: (e: { preventDefault(): void }) => void) => void (h.on[name] = fn),
      once: () => {},
      webContents: { on: () => {}, send: (_: string, e: unknown) => void h.sent.push(e) },
      loadFile: () => {},
      hide: () => {},
      show: () => {},
      focus: () => {},
      isDestroyed: () => false,
      isMinimized: () => false,
      isVisible: () => true,
      setTitleBarOverlay: (o: { height: number }) => h.overlay.push(o.height),
      setBackgroundColor: (c: string) => h.bg.push(c),
      setMinimumSize: (a: number, b: number) => void h.mins.push([a, b]),
      setResizable: () => {},
      setContentSize: () => {},
      center: () => {},
    }
  ),
}));
vi.mock("./icon", () => ({ appIcon: () => undefined }));
vi.mock("./window-colors", () => ({ appBackground: () => "#grey", setupBackground: () => "#white", titleBarSymbol: () => "#000" }));

import { MainWindow } from "./main-window";
import type { Config } from "../shared/schemas";

const make = (setupDone = true, busy = false, trayMissing = false) =>
  new MainWindow({ setupDone } as Config, { onVisible: () => {}, onHidden: () => {}, busy: () => busy, trayMissing: () => trayMissing });

describe("MainWindow and the macOS Dock", () => {
  it("closing the window hides the Dock icon and keeps the app alive", () => {
    h.dock.length = 0;
    const w = make();
    w.create(false);
    let prevented = false;
    h.on["close"]!({ preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
    expect(h.dock).toEqual(["hide"]);
  });

  it("showing the window brings the Dock icon back", () => {
    h.dock.length = 0;
    const w = make();
    w.create(false);
    w.show();
    expect(h.dock).toEqual(["show"]);
  });

  it("launching hidden starts without a Dock icon", () => {
    h.dock.length = 0;
    make().create(true);
    expect(h.dock).toEqual(["hide"]);
  });

  it("a real quit lets the window close without touching the Dock", () => {
    h.dock.length = 0;
    const w = make();
    w.create(false);
    w.quitting = true;
    let prevented = false;
    h.on["close"]!({ preventDefault: () => (prevented = true) });
    expect(prevented).toBe(false);
    expect(h.dock).toEqual([]);
  });
});

describe("MainWindow close without a tray icon", () => {
  it("asks first when an export or reading is running and does not quit", () => {
    const w = make(true, true, true);
    const ui = vi.spyOn(w, "sendUi").mockImplementation(() => {});
    const quit = vi.spyOn(w, "quit");
    w.create(false);
    let prevented = false;
    h.on["close"]!({ preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
    expect(ui).toHaveBeenCalledWith({ type: "confirm-quit" });
    expect(quit).not.toHaveBeenCalled();
  });

  it("quits at once when nothing is running", () => {
    const w = make(true, false, true);
    const quit = vi.spyOn(w, "quit").mockImplementation(() => {});
    vi.useFakeTimers();
    w.create(false);
    h.on["close"]!({ preventDefault: () => {} });
    vi.runAllTimers();
    vi.useRealTimers();
    expect(quit).toHaveBeenCalledOnce();
  });
});

describe("MainWindow bar height and background", () => {
  it("the app window has a 44 px title bar on the window grey", () => {
    h.bg.length = h.overlay.length = 0;
    make().create(false);
    expect([h.opts?.["backgroundColor"], h.bg, h.overlay]).toEqual(["#grey", ["#grey"], [44]]);
  });

  it("the setup window has a 32 px title bar on white", () => {
    h.bg.length = h.overlay.length = 0;
    make(false).create(false);
    expect([h.opts?.["backgroundColor"], h.bg, h.overlay]).toEqual(["#white", ["#white"], [32]]);
  });

  it("the overlay returns to the shell's 44 px once setup is done", () => {
    h.overlay.length = 0;
    const cfg = { setupDone: false } as Config;
    const w = new MainWindow(cfg, { onVisible: () => {}, onHidden: () => {}, busy: () => false, trayMissing: () => false });
    w.create(false);
    cfg.setupDone = true;
    w.applyMode();
    expect(h.overlay).toEqual([32, 44]);
  });
});

describe("MainWindow dragging", () => {
  it("watches the start and the end of a move so a move never resizes", () => {
    make().create(false);
    expect(typeof h.on["will-move"]).toBe("function");
    expect(typeof h.on["moved"]).toBe("function");
  });
});

describe("MainWindow minimum size", () => {
  it("after setup the window shrinks to 720x520, setup stays 960x660", () => {
    h.mins.length = 0;
    make(true).create(false);
    make(false).create(false);
    expect(h.mins).toEqual([
      [720, 520],
      [960, 660],
    ]);
  });
});

describe("MainWindow UI events", () => {
  it("keeps an event until the renderer listens, then delivers it", () => {
    h.sent.length = 0;
    const w = make();
    w.create(false);
    w.sendUi({ type: "record-meeting" });
    expect(h.sent).toEqual([]);
    w.uiReady();
    expect(h.sent).toEqual([{ type: "record-meeting" }]);
  });
});
