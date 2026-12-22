import { type BrowserWindow, ipcMain, type Rectangle, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TRAY_PANEL_ACTION, TRAY_PANEL_ACTIONS, TRAY_PANEL_SIZE, TRAY_PANEL_SIZE_EVENT, TRAY_PANEL_STAYS, TRAY_PANEL_VIEW, type TrayPanelAction, type TrayPanelView } from "../shared/tray-panel";
import { loadRenderer } from "./renderer-page";
import { createSecureWindow } from "./secure-window";
import { placePanel } from "./tray-panel-place";

const here = path.dirname(fileURLToPath(import.meta.url));
/** A click on the icon that closed the panel by blurring it must not open it again. */
const REOPEN_GUARD_MS = 250;

const MAX_CARD_HEIGHT = 600;
/** The window around a card: the height the page reported for this mode, else the measured default. */
const sizeOf = (v: TrayPanelView, card?: { mode: string; height: number }) => ({
  width: TRAY_PANEL_SIZE.width + 2 * TRAY_PANEL_SIZE.pad,
  height: (card?.mode === v.mode ? card.height : TRAY_PANEL_SIZE.height[v.mode]) + 2 * TRAY_PANEL_SIZE.pad,
});

/**
 * The panel a left click on the tray icon opens: what is happening now, the quick actions, and Open Speak Kit. One window, created on the first click
 * (so startup pays nothing) and then only hidden. It closes when it loses focus and on Esc.
 */
export function createTrayPanel(d: { view(): TrayPanelView; language(): string; act(a: TrayPanelAction): void }) {
  let win: BrowserWindow | null = null;
  let hiddenAt = 0;
  let sent = "";
  let icon: Rectangle = { x: 0, y: 0, width: 0, height: 0 };
  let view: TrayPanelView = { mode: "idle" };
  let card: { mode: string; height: number } | undefined;
  const alive = () => (win && !win.isDestroyed() ? win : null);

  const hide = () => {
    const w = alive();
    if (!w?.isVisible()) return;
    hiddenAt = Date.now();
    w.hide();
  };
  const push = (v: TrayPanelView) => {
    const payload = { view: v, language: d.language() };
    const key = JSON.stringify(payload);
    const w = alive();
    if (!w || key === sent) return;
    sent = key;
    w.webContents.send(TRAY_PANEL_VIEW, payload);
  };
  const onAction = (e: Electron.IpcMainEvent, a: unknown) => {
    if (e.sender !== alive()?.webContents || !TRAY_PANEL_ACTIONS.includes(a as TrayPanelAction)) return;
    if (!TRAY_PANEL_STAYS.includes(a as TrayPanelAction)) hide();
    d.act(a as TrayPanelAction);
  };
  const place = (w: BrowserWindow) => w.setBounds(placePanel(icon, sizeOf(view, card), screen.getDisplayMatching(icon).workArea));
  const onSize = (e: Electron.IpcMainEvent, h: unknown) => {
    const w = alive();
    if (e.sender !== w?.webContents || typeof h !== "number" || !Number.isFinite(h) || h < 1 || h > MAX_CARD_HEIGHT) return;
    card = { mode: view.mode, height: Math.ceil(h) };
    if (w.isVisible()) place(w);
  };
  const show = (w: BrowserWindow, at: Rectangle) => {
    icon = at;
    view = d.view();
    place(w);
    push(view);
    w.show();
    w.focus();
  };

  return {
    toggle(icon: Rectangle) {
      const w = alive();
      if (w?.isVisible()) return hide();
      if (Date.now() - hiddenAt < REOPEN_GUARD_MS) return;
      if (w) return show(w, icon);
      ipcMain.on(TRAY_PANEL_ACTION, onAction);
      ipcMain.on(TRAY_PANEL_SIZE_EVENT, onSize);
      const created = createSecureWindow(
        {
          ...sizeOf({ mode: "idle" }),
          frame: false,
          resizable: false,
          maximizable: false,
          minimizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          alwaysOnTop: true,
          show: false,
          transparent: true,
          hasShadow: false,
          webPreferences: { preload: path.join(here, "../preload/tray-panel.cjs") },
        },
        (loaded) => show(loaded, icon),
      );
      win = created;
      created.on("blur", hide);
      created.on("closed", () => {
        win = null;
        sent = "";
        ipcMain.removeListener(TRAY_PANEL_ACTION, onAction);
        ipcMain.removeListener(TRAY_PANEL_SIZE_EVENT, onSize);
      });
      created.webContents.on("did-finish-load", () => (sent = "")); // a reloaded page has forgotten the view
      created.webContents.on("render-process-gone", () => created.reload());
      created.webContents.on("before-input-event", (e, input) => {
        if (input.type !== "keyDown" || input.key !== "Escape") return;
        e.preventDefault();
        hide();
      });
      void loadRenderer(created, "tray-panel.html");
    },
    /** What the panel shows changed (a dictation started, an export moved on). */
    refresh() {
      const w = alive();
      if (!w?.isVisible()) return;
      view = d.view();
      push(view);
      if (w.getBounds().height !== sizeOf(view, card).height) place(w); // placed again from the icon, so the edge by it stays put
    },
    dispose() {
      alive()?.destroy();
    },
  };
}
