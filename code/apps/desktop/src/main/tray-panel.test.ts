import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { TRAY_PANEL_ACTION, TRAY_PANEL_SIZE_EVENT, type TrayPanelView } from "../shared/tray-panel";

const m = vi.hoisted(() => {
  type H = (...a: never[]) => void;
  const s = {
    win: null as null | FakeWin,
    ipc: new Map<string, H>(),
    onLoaded: (_w: unknown) => {},
    area: { x: 0, y: 0, width: 1920, height: 1040 },
  };
  class FakeWin {
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    visible = false;
    sent: unknown[] = [];
    handlers = new Map<string, H>();
    on = (e: string, f: H) => this.handlers.set(e, f);
    web = new Map<string, H>();
    webContents = { send: (_c: string, p: unknown) => this.sent.push(p), on: (e: string, f: H) => this.web.set(e, f) };
    isDestroyed = () => false;
    isVisible = () => this.visible;
    setBounds = (b: typeof this.bounds) => (this.bounds = b);
    getBounds = () => this.bounds;
    show = () => (this.visible = true);
    hide = () => (this.visible = false);
    focus = () => {};
    destroy = () => {};
    reload = () => {};
  }
  return { s, FakeWin };
});

vi.mock("electron", () => ({
  ipcMain: { on: (c: string, f: never) => m.s.ipc.set(c, f), removeListener: vi.fn() },
  screen: { getDisplayMatching: () => ({ workArea: m.s.area }) },
}));
vi.mock("./secure-window", () => ({
  createSecureWindow: (_o: unknown, onLoaded: (w: unknown) => void) => {
    m.s.win = new m.FakeWin();
    m.s.onLoaded = onLoaded;
    return m.s.win;
  },
}));
vi.mock("./renderer-page", () => ({ loadRenderer: async () => m.s.onLoaded(m.s.win) }));

import { createTrayPanel } from "./tray-panel";

const icon = { x: 1500, y: 1000, width: 24, height: 40 };
let view: TrayPanelView;
const make = () => {
  const act = vi.fn();
  return { act, panel: createTrayPanel({ view: () => view, language: () => "en", act }) };
};
const win = () => m.s.win!;
const fromPage = (c: string, ...a: unknown[]) => (m.s.ipc.get(c) as (...x: unknown[]) => void)({ sender: win().webContents }, ...a);

describe("createTrayPanel", () => {
  beforeEach(() => {
    view = { mode: "idle" };
    m.s.ipc.clear();
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
  });

  it("opens above the icon and sends the view", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    expect(win().visible).toBe(true);
    expect(win().bounds.y + win().bounds.height).toBe(icon.y);
    expect(win().sent).toEqual([{ view, language: "en" }]);
  });

  it("closes on blur, and a click on the icon right after does not reopen it", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    win().handlers.get("blur")!();
    expect(win().visible).toBe(false);
    panel.toggle(icon);
    expect(win().visible).toBe(false);
    vi.advanceTimersByTime(300);
    panel.toggle(icon);
    expect(win().visible).toBe(true);
  });

  it("closes on Esc", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    const prevent = vi.fn();
    win().web.get("before-input-event")!({ preventDefault: prevent } as never, { type: "keyDown", key: "Escape" } as never);
    expect(prevent).toHaveBeenCalled();
    expect(win().visible).toBe(false);
  });

  it("sizes the window from the card the page reports, keeping the edge by the icon", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    fromPage(TRAY_PANEL_SIZE_EVENT, 300);
    expect(win().bounds.height).toBe(316);
    expect(win().bounds.y + win().bounds.height).toBe(icon.y);
    fromPage(TRAY_PANEL_SIZE_EVENT, 99999);
    expect(win().bounds.height).toBe(316);
  });

  it("places a taller view from the icon again when the mode changes", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    view = { mode: "dictating", key: "F9" };
    panel.refresh();
    expect(win().bounds.y + win().bounds.height).toBe(icon.y);
    expect(win().bounds.height).toBeGreaterThan(202);
    expect(win().sent).toHaveLength(2);
  });

  it("opens below the icon of a top taskbar and stays attached after a resize", async () => {
    const { panel } = make();
    m.s.area = { x: 0, y: 40, width: 1920, height: 1000 };
    panel.toggle({ x: 600, y: 0, width: 24, height: 40 });
    await vi.advanceTimersByTimeAsync(0);
    expect(win().bounds.y).toBe(40);
    fromPage(TRAY_PANEL_SIZE_EVENT, 300);
    expect(win().bounds.y).toBe(40);
    m.s.area = { x: 0, y: 0, width: 1920, height: 1040 };
  });

  it("sends the view again after the page reloads", async () => {
    const { panel } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    win().web.get("did-finish-load")!();
    panel.refresh();
    expect(win().sent).toHaveLength(2);
  });

  it("ignores actions it does not know", async () => {
    const { panel, act } = make();
    panel.toggle(icon);
    await vi.advanceTimersByTimeAsync(0);
    fromPage(TRAY_PANEL_ACTION, "format-disk");
    fromPage(TRAY_PANEL_ACTION, "open");
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith("open");
  });
});
