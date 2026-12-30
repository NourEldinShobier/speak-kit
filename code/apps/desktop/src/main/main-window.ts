import { app, screen, type BrowserWindow } from "electron";
import { STATE_EVENT, UI_EVENT, type AppState, type UiEvent } from "../shared/ipc";
import type { Config } from "../shared/schemas";
import { closeOutcome } from "../shared/settings/behaviour";
import { appIcon } from "./icon";
import { devDir, loadRenderer } from "./renderer-page";
import { fitBounds, savedWindow, trackWindow } from "./window-state";
import { createSecureWindow } from "./secure-window";
import { trimMemory } from "./trim-memory";
import { createSizeGuard } from "./window-size-guard";
import { appBackground, setupBackground, titleBarSymbol } from "./window-colors";

/** A drag onto a monitor with another scale factor does not leave the window a different size. */
function keepSizeOnMove(w: BrowserWindow): void {
  const guard = createSizeGuard({
    getContentSize: () => w.getContentSize(),
    setContentSize: (a, b) => w.setContentSize(a, b),
    isMaximized: () => w.isMaximized(),
    isFullScreen: () => w.isFullScreen(),
    scaleFactor: () => screen.getDisplayMatching(w.getBounds()).scaleFactor,
  });
  w.on("will-move", guard.willMove);
  w.on("moved", guard.moved);
}
/**
 * Puts the window where it was when last saved and keeps tracking it (never the setup window). Maximizing would show the window, so it waits
 * for `maximize()`; `visible` is what was saved, for the dev runner's restarts.
 */
function restoreWindow(w: BrowserWindow, tracked: () => boolean): { visible: boolean; maximize(): void } | undefined {
  let pending = false;
  const saved = tracked() ? savedWindow("main") : undefined;
  const at =
    saved &&
    fitBounds(
      saved.bounds,
      screen.getAllDisplays().map((d) => d.workArea),
    );
  trackWindow(w, "main", { tracked, maximizePending: () => pending });
  if (!saved || !at) return undefined;
  w.setBounds(at);
  pending = saved.maximized;
  if (devDir()) process.stdout.write(`[dev-state] restored main ${at.x},${at.y} ${at.width}x${at.height}${saved.maximized ? " maximized" : ""}${saved.visible ? "" : " hidden"}\n`);
  return {
    visible: saved.visible,
    maximize() {
      if (!pending) return;
      pending = false;
      w.maximize();
    },
  };
}
const TITLE = "Speak Kit";
/** Window hidden this long (ms): destroy it. 0 disables. */
const HIDE_DESTROY_MS = Number(process.env.SPEAKKIT_DESTROY_MS ?? 30_000);

interface MainWindowEvents {
  /** The window became visible again (shown or restored). */
  onVisible(): void;
  /** The window was hidden or minimized: nothing should poll for it. */
  onHidden(): void;
  /** Something is still running (an export or a reading) that a quit would lose. */
  busy(): boolean;
  /** What exactly is running; the quit dialog lists it. */
  busyDetail?(): { recording: boolean; exporting: boolean };
  /** The system could not create the tray icon: the window cannot be hidden, because nothing would bring it back. */
  trayMissing?(): boolean;
}

/**
 * The main app window. Closing hides it to the tray; after HIDE_DESTROY_MS hidden it is destroyed to free the renderer, and the
 * next show() builds it again. It owns the quitting flag, because only a real quit may let the window close.
 */
export class MainWindow {
  quitting = false;
  #win: BrowserWindow | null = null;
  #pendingUi: UiEvent[] = [];
  /** The renderer has subscribed to UI events. Until then they wait: a rebuilt window loads long before its screens listen. */
  #ready = false;
  #config: Config;
  #events: MainWindowEvents;

  constructor(config: Config, events: MainWindowEvents) {
    this.#config = config;
    this.#events = events;
  }

  get window(): BrowserWindow | null {
    return this.#win && !this.#win.isDestroyed() ? this.#win : null;
  }

  isVisible(): boolean {
    const w = this.window;
    return !!w && w.isVisible() && !w.isMinimized();
  }

  isFocused(): boolean {
    return !!this.window?.isFocused();
  }

  /** Is this webContents the main window's? */
  owns(c: Electron.WebContents): boolean {
    return this.window?.webContents === c;
  }

  /** A hidden or minimized window is skipped; it is sent the state when it shows again. */
  sendState(state: AppState): void {
    if (this.isVisible()) this.window?.webContents.send(STATE_EVENT, state);
  }

  sendUi(e: UiEvent): void {
    const w = this.window;
    if (w && this.#ready) w.webContents.send(UI_EVENT, e);
    else this.#pendingUi.push(e);
  }

  /** The renderer says it listens: everything that waited is delivered. */
  uiReady(): void {
    const w = this.window;
    if (!w) return;
    this.#ready = true;
    for (const e of this.#pendingUi.splice(0)) w.webContents.send(UI_EVENT, e);
  }

  show(): void {
    void app.dock?.show(); // macOS: the Dock icon comes back with the window (undefined elsewhere)
    const w = this.window;
    if (!w) return this.create(false);
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  }

  hide(): void {
    this.window?.hide();
    app.dock?.hide(); // macOS: hidden to the menu bar, no Dock icon until the window is shown again
  }

  /** Setup is a fixed 960x660 window; after setup the app window is 1280x800 and resizable. */
  applyMode(first = false): void {
    const w = this.window;
    if (!w) return;
    if (process.platform !== "darwin") w.setTitleBarOverlay(this.#overlay()); // macOS keeps its traffic lights
    w.setBackgroundColor(this.#background());
    if (this.#config.setupDone) {
      w.setMinimumSize(720, 520); // narrower than 900 px the sidebar collapses to an icon rail
      w.setResizable(true);
      if (!first) {
        w.setContentSize(1280, 800);
        w.center();
        // Setup run again: back to the size the app window had.
        const saved = savedWindow("main");
        const at =
          saved &&
          fitBounds(
            saved.bounds,
            screen.getAllDisplays().map((d) => d.workArea),
          );
        if (at) w.setBounds(at);
        if (saved?.maximized) w.maximize();
      }
    } else {
      w.setMinimumSize(960, 660);
      w.setResizable(false);
      w.setContentSize(960, 660);
    }
  }

  create(hidden: boolean): void {
    const done = this.#config.setupDone;
    const w = (this.#win = createSecureWindow(
      {
        useContentSize: true,
        width: done ? 1280 : 960,
        height: done ? 800 : 660,
        title: TITLE,
        show: false,
        backgroundColor: this.#background(),
        icon: appIcon(),
        titleBarStyle: "hidden",
        ...(process.platform === "darwin" ? { trafficLightPosition: { x: 16, y: 14 } } : { titleBarOverlay: this.#overlay() }),
        webPreferences: { backgroundThrottling: true }, // hidden window: timers and rendering are throttled by Chromium
      },
      () => {}, // UI events wait for uiReady(), not for the load
    ));
    this.applyMode(true);
    this.#ready = false;
    w.webContents.on("did-start-loading", () => (this.#ready = false));
    const restored = restoreWindow(w, () => this.#config.setupDone);
    if (devDir() && restored?.visible) hidden = false;
    if (hidden) app.dock?.hide(); // launched with --hidden: menu bar only
    w.once("ready-to-show", () => {
      if (hidden) return void w.once("show", () => restored?.maximize());
      restored?.maximize();
      w.show();
    });
    // Hidden to the tray for a while: drop the renderer and GPU memory (about 200 MB); show() rebuilds it in a moment.
    let destroyTimer: NodeJS.Timeout | undefined;
    w.on("show", () => {
      clearTimeout(destroyTimer);
      this.#events.onVisible();
    });
    w.on("restore", () => this.#events.onVisible());
    w.on("hide", () => {
      this.#events.onHidden();
      if (HIDE_DESTROY_MS > 0) destroyTimer = setTimeout(() => !w.isDestroyed() && !w.isVisible() && w.destroy(), HIDE_DESTROY_MS);
    });
    w.on("minimize", () => this.#events.onHidden());
    keepSizeOnMove(w);
    // Closing hides to the tray; only Quit (tray menu or app.quit) really exits.
    w.on("close", (e) => this.#onClose(e));
    w.on("closed", () => {
      if (this.#win === w) {
        this.#win = null;
        this.#ready = false;
      }
      // Once the closed page's objects are let go.
      setTimeout(trimMemory, 1000).unref();
    });
    void loadRenderer(w, "index.html");
  }

  #onClose(e: { preventDefault(): void }): void {
    if (this.quitting) return;
    e.preventDefault();
    const outcome = closeOutcome(this.#events.busy(), this.#events.trayMissing?.() ?? false);
    if (outcome === "confirm-quit") {
      this.sendUi({ type: "confirm-quit", ...this.#events.busyDetail?.() }); // the same dialog the tray Quit opens; the window stays open meanwhile
      return;
    }
    if (outcome === "quit") {
      setImmediate(() => this.quit()); // quitting inside the close event is ignored for the window that is closing
      return;
    }
    this.hide();
  }

  /** Really quit: lets the window close, then exits the app. */
  quit(): void {
    this.quitting = true;
    app.quit();
  }

  /** White while setup runs (no grey flash), the window grey afterwards. */
  #background() {
    return this.#config.setupDone ? appBackground() : setupBackground();
  }

  #overlay() {
    return {
      color: "#00000000",
      symbolColor: titleBarSymbol(),
      height: this.#config.setupDone ? 44 : 32, // shell title bar 44 (--bar-h), setup window 32 (its title bar, setup.css)
    };
  }
}
