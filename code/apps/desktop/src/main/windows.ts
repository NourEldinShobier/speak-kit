import { type BrowserWindow, screen, type BrowserWindowConstructorOptions, type Rectangle } from "electron";
import { devDir, loadRenderer } from "./renderer-page";
import { fitBounds, savedWindow, trackWindow } from "./dev-state";
import { createSecureWindow } from "./secure-window";
import { STATE_EVENT, UI_EVENT, type AppState, type UiEvent } from "../shared/ipc";

type FloatPage = "mini";

/** Transparent room around the card for its shadow (24 px). The renderer pads its page by the same amount (float.css `--float-pad`). */
export const FLOAT_PAD = 24;

/**
 * A small frameless window (mini player). It exists only while it is in use: opening creates it, closing destroys
 * it, so a hidden SpeakKit holds no renderer for them. Messages sent before the page has loaded wait in a queue.
 */
export class FloatWindow {
  #page: FloatPage;
  #options: BrowserWindowConstructorOptions;
  #win: BrowserWindow | null = null;
  #pending: [string, unknown][] = [];
  #loaded = false;
  #state: () => AppState;

  constructor(page: FloatPage, options: BrowserWindowConstructorOptions, state: () => AppState) {
    this.#page = page;
    const { width, height } = options;
    this.#options = { ...options, ...(width && height ? { width: width + 2 * FLOAT_PAD, height: height + 2 * FLOAT_PAD } : {}) };
    this.#state = state;
  }

  get window(): BrowserWindow | null {
    return this.#win && !this.#win.isDestroyed() ? this.#win : null;
  }

  /** Creates the window if needed. `at` places a new window (an open one stays where the user dragged it); `focus` false shows it without taking focus from the app being read. */
  open(at: Rectangle | ((size: { width: number; height: number }) => Rectangle), focus: boolean): BrowserWindow {
    let w = this.window;
    if (!w) {
      this.#loaded = false;
      w = this.#win = createSecureWindow(
        {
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
          ...this.#options,
        },
        (loaded) => {
          this.#loaded = true;
          loaded.webContents.send(STATE_EVENT, this.#state());
          for (const [ch, payload] of this.#pending.splice(0)) loaded.webContents.send(ch, payload);
        },
      );
      w.on("closed", () => (this.#win = null));
      // macOS: a read can start in a full-screen app on another Space; the mini player must show up there too.
      if (process.platform === "darwin") {
        w.setAlwaysOnTop(true, "floating");
        w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      }
      void loadRenderer(w, `${this.#page}.html`);
      const size = w.getSize();
      const saved = devDir() && savedWindow(this.#page);
      const back = saved && fitBounds(saved.bounds, screen.getAllDisplays().map((d) => d.workArea)); // dev restart: where it was dragged to
      w.setBounds(back || (typeof at === "function" ? at({ width: size[0]!, height: size[1]! }) : at));
      if (devDir()) trackWindow(w, this.#page);
    }
    if (!w.isVisible()) {
      if (focus) w.show();
      else w.showInactive();
    }
    return w;
  }

  close(): void {
    this.window?.destroy();
    this.#win = null;
    this.#pending = [];
  }

  /** Is this webContents ours? Used to accept IPC calls only from windows the app created. */
  owns(contents: Electron.WebContents): boolean {
    return this.window?.webContents === contents;
  }

  sendState(state: AppState): void {
    this.#send(STATE_EVENT, state);
  }

  sendUi(e: UiEvent): void {
    this.#send(UI_EVENT, e);
  }

  #send(channel: string, payload: unknown) {
    const w = this.window;
    if (!w) return;
    if (this.#loaded) w.webContents.send(channel, payload);
    else if (channel !== STATE_EVENT) this.#pending.push([channel, payload]); // the state is sent in full once loaded
  }
}

/** Bottom-right corner of the primary display's work area, above the taskbar; `margin` is the gap to the card, not to the transparent frame. */
export const cornerOf =
  (margin = 16) =>
  (size: { width: number; height: number }): Rectangle => {
    const wa = screen.getPrimaryDisplay().workArea;
    return { ...size, x: wa.x + wa.width - size.width - margin + FLOAT_PAD, y: wa.y + wa.height - size.height - margin + FLOAT_PAD };
  };
