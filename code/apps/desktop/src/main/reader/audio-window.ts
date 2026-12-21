import type { BrowserWindow } from "electron";
import { loadRenderer } from "../renderer-page";
import { createSecureWindow } from "../secure-window";
import { STATE_EVENT, UI_EVENT, type AppState, type UiEvent } from "../../shared/ipc";

/**
 * The page that plays a reading. It is never shown: no frame, no taskbar button, no Alt+Tab entry, no focus. It exists only while something is read
 * (open creates it, close destroys it). Messages sent before the page has loaded wait in a queue; the state is sent in full once it has.
 */
export class AudioWindow {
  readonly #state: () => AppState;
  #win: BrowserWindow | null = null;
  #pending: UiEvent[] = [];
  #loaded = false;

  readonly #lost: (why: string) => void;

  /** `lost` is told when the page crashes or does not load, so the reading fails instead of hanging in silence. */
  constructor(state: () => AppState, lost: (why: string) => void = () => {}) {
    this.#state = state;
    this.#lost = lost;
  }

  get window(): BrowserWindow | null {
    return this.#win && !this.#win.isDestroyed() ? this.#win : null;
  }

  open(): void {
    if (this.window) return;
    this.#loaded = false;
    const w = (this.#win = createSecureWindow(
      // backgroundThrottling off: a page nobody sees would otherwise have its timers and audio clock slowed.
      { show: false, skipTaskbar: true, focusable: false, width: 1, height: 1, webPreferences: { backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" } },
      (loaded) => {
        if (this.#win !== w) return; // a page already replaced by a newer one
        this.#loaded = true;
        loaded.webContents.send(STATE_EVENT, this.#state());
        for (const e of this.#pending.splice(0)) loaded.webContents.send(UI_EVENT, e);
      },
    ));
    w.on("closed", () => void (this.#win === w && (this.#win = null))); // a late event of an old page must not drop the new one
    w.webContents.on("render-process-gone", (_e, d) => this.#drop(w, `the audio page stopped (${d.reason})`));
    void loadRenderer(w, "audio.html").catch((e: unknown) => this.#drop(w, `the audio page did not load: ${e instanceof Error ? e.message : String(e)}`));
  }

  #drop(w: BrowserWindow, why: string): void {
    if (this.#win !== w) return;
    this.close();
    this.#lost(why);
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
    const w = this.window;
    if (w && this.#loaded) w.webContents.send(STATE_EVENT, state);
  }

  sendUi(e: UiEvent): void {
    const w = this.window;
    if (!w) return;
    if (this.#loaded) w.webContents.send(UI_EVENT, e);
    else this.#pending.push(e);
  }
}
