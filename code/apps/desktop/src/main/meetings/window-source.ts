import { ipcMain, type BrowserWindow, type IpcMainEvent } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MEETING_FROM_PAGE, MEETING_TO_PAGE, type FromPage, type ToPage } from "../../shared/meetings/contract";
import { createSecureWindow } from "../secure-window";
import type { CaptureHandlers, CaptureSource } from "./capture";

const here = path.dirname(fileURLToPath(import.meta.url));
const OPEN_MS = 15_000;
const CLOSE_MS = 3_000;

/**
 * A hidden window that only runs the meeting recorder page, in a session of its own: it alone gets the microphone and the system's sound output
 * (`loopback`, Windows), no screen picture and no camera. A new window per recording, destroyed afterwards.
 */
function openWindow(): BrowserWindow {
  const w = createSecureWindow(
    {
      show: false,
      width: 320,
      height: 200,
      webPreferences: { partition: "speakkit-meeting-recorder", backgroundThrottling: false, preload: path.join(here, "../preload/meeting-recorder.cjs") },
    },
    () => {},
  );
  const { session } = w.webContents;
  const id = w.webContents.id;
  const audioOnly = (kinds: readonly string[] | undefined) => !!kinds && kinds.length > 0 && kinds.every((k) => k === "audio");
  session.setPermissionRequestHandler((...[contents, permission, callback, details]) => {
    callback(contents.id === id && (permission === "display-capture" || (permission === "media" && audioOnly((details as { mediaTypes?: string[] }).mediaTypes))));
  });
  session.setPermissionCheckHandler((...[contents, permission, , details]) => !!contents && contents.id === id && permission === "media" && (details as { mediaType?: string }).mediaType === "audio");
  session.setDisplayMediaRequestHandler((request, callback) => {
    if (!w.isDestroyed() && request.frame === w.webContents.mainFrame) callback({ audio: "loopback" });
    else callback({});
  });
  return w;
}

type Opened = Awaited<ReturnType<CaptureSource["open"]>>;

/** What the recorder page of this window sends, and who hears it. */
function messagesFrom(win: BrowserWindow, h: CaptureHandlers, on: { ready(): void; opened(r: Opened): void; closed(): void }) {
  return (e: IpcMainEvent, m: FromPage) => {
    if (e.sender !== win.webContents) return;
    if (m.type === "ready") on.ready();
    else if (m.type === "opened") on.opened(m.error ? { ok: false, reason: m.error } : { ok: true, devices: m.devices });
    else if (m.type === "block") h.block(m.at, m.you, m.others);
    else if (m.type === "track") h.track(m.track, m.status);
    else on.closed();
  };
}

/** Waits for the page to say it has closed, or gives up after a short time. */
const untilClosed = (ask: (done: () => void) => void) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, CLOSE_MS);
    ask(() => {
      clearTimeout(timer);
      resolve();
    });
  });

export function createWindowSource({ page }: { page: string }): CaptureSource {
  let w: BrowserWindow | undefined;
  let onMessage: ((e: IpcMainEvent, m: FromPage) => void) | undefined;
  let opened: ((r: Opened) => void) | undefined;
  let closed: (() => void) | undefined;
  let alive = false;
  const send = (c: ToPage) => w?.webContents.send(MEETING_TO_PAGE, c);
  const drop = () => {
    if (onMessage) ipcMain.off(MEETING_FROM_PAGE, onMessage);
    if (w && !w.isDestroyed()) w.destroy();
    w = undefined;
    alive = false;
  };

  return {
    open(h, only) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => opened?.({ ok: false, reason: "recorder-window" }), OPEN_MS);
        opened = (r) => {
          opened = undefined;
          clearTimeout(timer);
          resolve(r);
        };
        const win = (w = openWindow());
        onMessage = messagesFrom(win, h, { ready: () => send({ type: "open", only }), opened: (r) => opened?.(r), closed: () => closed?.() });
        ipcMain.on(MEETING_FROM_PAGE, onMessage);
        alive = true;
        win.on("query-session-end", () => h.shutdown?.()); // Windows is shutting down or signing out
        win.webContents.once("render-process-gone", () => {
          alive = false;
          opened?.({ ok: false, reason: "recorder-window" });
          closed?.();
          h.died();
        });
        win.loadURL(page).catch(() => opened?.({ ok: false, reason: "recorder-window" }));
      });
    },
    async close() {
      if (alive) {
        await untilClosed((done) => {
          closed = done;
          send({ type: "close" });
        });
      }
      drop();
    },
  };
}
