import type { Transcripts } from "@speakkit/transcripts";
import { app, dialog, ipcMain, shell, type BrowserWindow } from "electron";
import { statfs } from "node:fs/promises";
import path from "node:path";
import { MEETINGS_ARGS } from "../../shared/meetings/args";
import { MEETINGS_EVENT, MEETINGS_FLUSH_EVENT, MEETINGS_METHODS, MEETINGS_PREVIEW_EVENT, meetingsChannel, type MeetingsMethod } from "../../shared/meetings/channels";
import { registerValidatedIpc } from "../ipc-register";
import { createMeetingCapture, type CaptureSource, type MeetingPorts } from "./capture";
import { createFakeSource } from "./fake-source";
import { createMeetingFiles } from "./files";
import { createPreview } from "./preview";
import { createMeetingService, type MeetingService, type MeetingServiceOptions } from "./service";
import { createWindowSource } from "./window-source";

export interface MeetingsOptions extends Omit<MeetingServiceOptions, "capture" | "library"> {
  library: Promise<Transcripts>;
  ports: MeetingPorts;
  /** The URL of the recorder page. */
  page: string;
  parent(): BrowserWindow | null;
  /** End-to-end runs: made-up sound instead of the recorder window. */
  fake?: boolean;
}

/** How long a quit waits for the window to save what was typed. */
const FLUSH_MS = 1500;

export interface Meetings extends MeetingService {
  /** Before the app quits: asks the window to save typed notes. Ends when it has, or after a short time. */
  flushNotes(): Promise<void>;
}

type AppWindow = () => Electron.WebContents | undefined;

const previewFor = (source: () => CaptureSource, window: AppWindow) =>
  createPreview({
    source,
    send: (p) => window()?.send(MEETINGS_PREVIEW_EVENT, p),
    freeBytes: async () => {
      const d = await statfs(app.getPath("userData"));
      return d.bavail * d.bsize;
    },
  });

const filesFor = (library: Promise<Transcripts>, parent: MeetingsOptions["parent"]) =>
  createMeetingFiles(library, {
    async pickSave(name, ext) {
      const w = parent();
      const opts = { defaultPath: path.join(app.getPath("documents"), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      return r.canceled ? undefined : r.filePath;
    },
    reveal: (file) => shell.showItemInFolder(file),
  });

/** Asks the window to save typed notes, and hears back through `flushed`. */
function noteFlush(window: AppWindow) {
  let flushed = () => {};
  const flushNotes = async () => {
    const c = window();
    // A page that is not up has nothing typed, and would not answer.
    if (!c || c.isLoading() || c.isCrashed()) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, FLUSH_MS);
      flushed = () => (clearTimeout(timer), done());
      c.send(MEETINGS_FLUSH_EVENT);
    });
  };
  return { flushNotes, flushed: () => flushed() };
}

/** Turns the level check on and off for the window that is there now. */
function previewSwitch(preview: ReturnType<typeof createPreview>, parent: MeetingsOptions["parent"]) {
  // A window that reloads or goes away must not leave the microphone open.
  const release = () => void preview.set(false);
  return (on: boolean) => {
    // Looked up now: the window is made after this setup runs, and may be a new one.
    const w = parent();
    w?.off("hide", release).webContents.off("did-start-loading", release);
    if (on) w?.on("hide", release).webContents.on("did-start-loading", release);
    return preview.set(on);
  };
}

/** Meetings in the desktop app: the capture, the library hand-over and the IPC of the app window. */
export function setupMeetings({ ports, page, parent, fake, ...o }: MeetingsOptions): Meetings {
  const dir = path.join(app.getPath("userData"), "meetings");
  const source = () => (__TEST_CODE__ && fake ? createFakeSource() : createWindowSource({ page }));
  const capture = createMeetingCapture({ dir, ports, source });
  const window = () => {
    const c = parent()?.webContents;
    return c && !c.isDestroyed() ? c : undefined;
  };
  const preview = previewFor(source, window);
  const files = filesFor(o.library, parent);
  const openSettings = (p: "microphone" | "storage") => shell.openExternal(p === "microphone" ? "ms-settings:privacy-microphone" : "ms-settings:storagesense");
  const service = createMeetingService({
    ...o,
    capture,
    onState: (s, active) => {
      o.onState(s, active);
      window()?.send(MEETINGS_EVENT, s);
    },
  });
  const notes = noteFlush(window);
  const own = {
    ...files,
    flushed: () => notes.flushed(),
    list: async () => (await o.library).meetings(),
    search: async (query: string) => (await o.library).searchMeetings(query),
    setOthersName: async (id: string, name: string) => (await o.library).setOthersName(id, name),
    openSettings,
    preview: previewSwitch(preview, parent),
    state: async () => service.state(),
    // The level check lets go of the devices before the recording takes them.
    start: async (a: Parameters<MeetingService["start"]>[0]) => {
      await preview.set(false);
      return service.start(a);
    },
  };
  registerValidatedIpc<MeetingsMethod>(ipcMain, {
    methods: MEETINGS_METHODS,
    channel: meetingsChannel,
    args: MEETINGS_ARGS,
    handler: (m) => (m in own ? own[m as keyof typeof own] : service[m as keyof typeof service]) as (...a: unknown[]) => unknown,
    trusted: (e) => parent()?.webContents === e.sender,
  });
  void service.init().catch((e: unknown) => o.warn("meetings did not start", e instanceof Error ? e.message : String(e)));
  return { ...service, flushNotes: notes.flushNotes };
}
