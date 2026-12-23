import { screen, type BrowserWindow } from "electron";
import type { HudView } from "../../shared/dictation/contract";
import { HUD_EVENT } from "../../shared/dictation/channels";
import { createSecureWindow } from "../secure-window";
import { hudChrome, raiseAboveEverything } from "./hud-chrome";
import { hudPosition, mouseMode } from "./hud-place";
import type { HudState, HudWindow } from "./hud";
import { activeLocale } from "../../shared/i18n";

let reduceMotion = false;
/** Settings > Reduce motion also governs the HUD window, which has its own page. */
export const setHudReduceMotion = (on: boolean): void => void (reduceMotion = on);

export interface HudWindowOptions {
  /** Page to load. The built-in page draws the states; a custom page reads `data-kind`, `data-tone` and `data-text` on <body> and `--hud-level` on <html>. */
  page?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  /** The page talks to the app through the preload bridge (the app's own HUD page); the built-in page needs none. */
  bridge?: boolean | undefined;
}

// Logical properties only (check-css); colours stay literal because this page is outside the app's stylesheet.
const PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
html{--hud-level:0;background:transparent;font:500 13px/16px system-ui,sans-serif;color:#1a1a1a}
body{margin:0;box-sizing:border-box;block-size:100vh;display:flex;align-items:center;justify-content:center;gap:10px;padding-inline:11px;border:1px solid #e5e5e5;border-radius:8px;background:#fff;box-shadow:0 2px 6px rgb(0 0 0 / .06)}
body::before{content:"";display:block;inline-size:calc(16px + 140px * var(--hud-level));block-size:8px;border-radius:4px;background:#2563eb;transition:inline-size 60ms linear}
body[data-kind=transcribing]::before{inline-size:64px;animation:wait 1s ease-in-out infinite}
body[data-kind=notice]::before{inline-size:8px;background:#6b7280}
body[data-kind=notice][data-tone=error]::before{background:#d92d20}
body[data-kind=notice]::after{content:attr(data-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@keyframes wait{50%{opacity:.35}}
@media(prefers-color-scheme:dark){html{color:#f5f5f5}body{background:#1f1f1f;border-color:#333;box-shadow:0 2px 8px rgb(0 0 0 / .4)}}
</style><body></body>`;

export const HUD_PAGE_URL = `data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`;

const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));

/** The script that puts a state on the page: attributes and one CSS variable, so a page needs no code of its own to show it. */
export function stateScript(state: HudState): string {
  if (state.kind === "view") return "void 0";
  const level = state.kind === "recording" ? clamp01(state.level) : 0;
  const tone = state.kind === "notice" ? state.tone : "";
  const text = state.kind === "notice" ? state.text : "";
  return `(() => {
    document.documentElement.style.setProperty("--hud-level", ${JSON.stringify(String(level))});
    const b = document.body;
    b.dataset.kind = ${JSON.stringify(state.kind)};
    b.dataset.tone = ${JSON.stringify(tone)};
    b.dataset.text = ${JSON.stringify(text)};
  })()`;
}

/** Applies a view's mouse mode to the window. Level updates arrive many times a second, so the window is touched only when the mode changes, which keeps a hover over the cancel button. */
function mouseGate(w: Pick<BrowserWindow, "setIgnoreMouseEvents">) {
  let mode: ReturnType<typeof mouseMode> = "ignore";
  const apply = (ignore: boolean, forward: boolean) => w.setIgnoreMouseEvents(ignore, { forward });
  return {
    view(view: HudView): void {
      const next = mouseMode(view);
      if (next !== mode) apply(next !== "click", next === "forward");
      mode = next;
    },
    /** The pointer is over (or left) a button of a recording. */
    over(on: boolean): void {
      if (mode === "forward") apply(!on, true);
    },
    reset(): void {
      mode = "ignore";
      apply(true, false);
    },
  };
}

/** Puts the window on the display the pointer is on and shows it. setBounds, not setPosition: a window moved to a display with another scale factor keeps its size only when the whole rectangle is given. A screen narrower than the window (high scaling) narrows it, so it stays inside the work area. */
function showAtCursor(w: Pick<BrowserWindow, "setBounds" | "showInactive">, size: { width: number; height: number }, place: "top" | "bottom"): void {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const fit = { width: Math.min(size.width, area.width), height: size.height };
  w.setBounds({ ...hudPosition(area, fit, place), ...fit });
  w.showInactive();
}

/**
 * A small always-on-top window that ignores the mouse and cannot take focus: `focusable: false` keeps it from being activated, `showInactive` keeps
 * the foreground window foreground, and the "screen-saver" level keeps it above full-screen windowed apps (on macOS also a panel on every Space).
 */
export function openHudWindow({ page = HUD_PAGE_URL, width = 240, height = 56, bridge = false }: HudWindowOptions = {}): HudWindow {
  let settle!: { resolve(): void; reject(e: unknown): void };
  const ready = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
  const w = createSecureWindow(
    {
      width,
      height,
      show: false,
      frame: false,
      transparent: true,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      resizable: false,
      ...hudChrome(process.platform).window,
      backgroundColor: "#00000000",
      // The HUD page needs no bridge to the app.
      webPreferences: { backgroundThrottling: false, ...(bridge ? {} : { preload: "" }) },
    },
    () => settle.resolve(),
  );
  raiseAboveEverything(w, hudChrome(process.platform));
  const mouse = mouseGate(w);
  mouse.reset();
  w.loadURL(page).catch(settle.reject);

  return {
    ready,
    get destroyed() {
      return w.isDestroyed();
    },
    owns: (contents) => contents === w.webContents,
    push(state) {
      if (state.kind === "view") {
        // Buttons in the pill need the mouse; everything else lets clicks fall through to the app underneath.
        mouse.view(state.view);
        w.webContents.send(HUD_EVENT, { ...state.view, locale: activeLocale(), reduceMotion });
        return;
      }
      w.webContents.executeJavaScript(stateScript(state)).catch(() => {
        // The page can be gone by the time the script runs (window destroyed right after a show).
      });
    },
    pointerOver: mouse.over,
    showInactive(place = "bottom") {
      showAtCursor(w, { width, height }, place);
    },
    hide: () => (mouse.reset(), w.hide()),
    destroy() {
      if (!w.isDestroyed()) w.destroy();
    },
  };
}
