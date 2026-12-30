import { app, type BrowserWindow, clipboard } from "electron";
import path from "node:path";
import type { Api } from "../shared/ipc";
import type { ConfigPatch } from "../shared/schemas";
import { applyLanguage } from "../shared/i18n";
import type { ShortcutId } from "../shared/shortcuts";
import { IDLE_READER } from "../shared/reader";
import { UPDATE_UNSUPPORTED } from "../shared/updates";
import type { Ctx } from "./context";
import { desktopTestHook } from "./desktop-test-hook";
import { createDesktopToasts, engineAnnouncer, meetingAnnouncer, rewriteAnnouncer, speechAnnouncer } from "./desktop-toasts";
import { setupShortcuts } from "./desktop-shortcuts";
import { desktopAutomation } from "./automation";
import { desktopStreams } from "./automation/streams";
import { createExports } from "./export/service";
import type { ExportSlot, RootRuntime } from "./effect";
import { createExtensionInstall } from "./extension-install";
import { createReading } from "./reader/service";
import { setupTray } from "./desktop-tray";
import { createUpdates } from "./updates-service";
import { setHudReduceMotion } from "./dictation";
import { registerDictationIpc } from "./dictation";
import { hotkeyPermissionsReady } from "../shared/permissions/guide";
import { setupPermissions } from "./system/permissions";
import { registerSpeechModelsIpc } from "./speech-models/ipc";
import { deleteStorageItem, listStorageItems, type StorageItemDeps } from "./storage-items";
import { DictationService, type DictationServiceOptions } from "./dictation";
import { setupTranscripts } from "./transcripts";
import { setupMeetings, type Meetings } from "./meetings";
import { transcriptNotes } from "./transcripts/notes";
import { areaPatcher } from "./settings-areas";
import type { VoiceChat } from "./voice-chat/service";
import { fakeUpdater } from "./updates-fake";

interface DesktopOptions {
  parent: () => BrowserWindow | null;
  /** The root runtime and the slot the exports bind their jobs to. */
  exportRuntime: RootRuntime;
  exportSlot: ExportSlot;
  /** Directory of the bundled main-process files (mp3-worker.js sits next to index.js). */
  distDir: string;
  requestQuit(): void;
  retryEngine(): Promise<unknown>;
  /** Tests only: releases the voice engine as the idle timer does; false while it is not ready or is busy. */
  unloadEngine(): Promise<boolean>;
  /** The test hook (SPEAKKIT_TEST): shortcuts and toasts are simulated instead of touching the OS. */
  test: boolean;
  /** Version the fake updater announces (tests only; see test-env.ts). */
  fakeUpdate?: string | undefined;
  /** Tests only: meetings record made-up sound. */
  fakeMeeting?: boolean;
  meetingPage: string;
  /** Where dictation keeps its history and models, and its speech worker. */
  dictation: Pick<DictationServiceOptions, "dataDir" | "modelsDir" | "sttWorker" | "writerWorker" | "micOwner" | "pageSite" | "providers"> & {
    /** Claims the microphone for a feature (dictation waits while it is held); returns the release. */
    micClaim: (name: string) => () => void;
  };
  /** The notice the tray menu shows while the window is closed. */
  trayNotice(): string | undefined;
  /** The OpenAI key lives with the voice chat; the transcript notes borrow it. */
  voiceChat: Pick<VoiceChat, "complete">;
}

const shortcutActions = (reading: ReturnType<typeof createReading>, showWindow: () => void): Record<ShortcutId, () => void> => ({
  "open-app": showWindow,
  "read-selection": () => void reading.readSelection(),
  "play-pause": () => reading.controller.command({ type: "toggle" }),
});

const readerHandlers = (reading: ReturnType<typeof createReading>) =>
  ({
    reader: async (cmd) => reading.command(cmd),
    readerStarted: async (epoch, index) => reading.started(epoch, index),
    readerDone: async (epoch, index) => reading.done(epoch, index),
  }) satisfies Partial<Api>;

// Restart now: what is running stops first; quitAndInstall then quits the app itself.
function stopForRestart(reading: ReturnType<typeof createReading>, exports: ReturnType<typeof createExports>): void {
  reading.controller.command({ type: "stop" });
  exports.dispose();
}

/** The dictation IPC, and the permissions the hotkey needs. */
function wireDictation(parent: DesktopOptions["parent"], dictation: DictationService): void {
  registerDictationIpc(dictation, (c) => parent()?.webContents === c);
  registerSpeechModelsIpc(dictation.speech, (c) => parent()?.webContents === c);
  watchPermissions(parent, dictation);
}

/** Permissions the dictation hotkey needs; the hotkey is retried when they get allowed. */
function watchPermissions(parent: DesktopOptions["parent"], dictation: DictationService): void {
  const permissions = setupPermissions(
    () => parent()?.webContents,
    (s) => void dictation.retryHotkey(hotkeyPermissionsReady(s.states)),
    () => ({ none: "no-device", busy: "device-busy" } as const)[dictation.mic.status.kind as "none" | "busy"] ?? null,
  );
  // Nothing tells the app when a switch is flipped in System Settings: read again when the person comes back to the app.
  app.on("browser-window-focus", permissions.refresh);
}

/** The IPC methods the desktop features add. */
function desktopHandlers(f: {
  reading: ReturnType<typeof createReading>;
  exports: ReturnType<typeof createExports>;
  updates: ReturnType<typeof createUpdates>;
  shortcuts: ReturnType<typeof setupShortcuts>;
  extension: ReturnType<typeof createExtensionInstall>;
  storage: StorageItemDeps;
}) {
  return {
    storageItems: () => listStorageItems(f.storage),
    deleteStorageItem: (id) => deleteStorageItem(f.storage, id),
    ...f.exports.handlers,
    ...f.updates.handlers,
    ...f.shortcuts.handlers,
    ...readerHandlers(f.reading),
    ...f.extension,
  } satisfies Partial<Api>;
}

/** What the "Free up space" list reads and deletes through. */
function storageDeps(ctx: Ctx, o: DesktopOptions, p: { dictation: DictationService; exports: ReturnType<typeof createExports> }): StorageItemDeps {
  const speech = p.dictation.speech;
  return {
    dataDir: o.dictation.dataDir,
    modelsDir: o.dictation.modelsDir,
    speech,
    neededModels: () => {
      const { autoSwitch } = ctx.config.engines;
      const rules = autoSwitch.enabled ? autoSwitch.rules.map((r) => r.model) : [];
      return speech.switcher.switching ? [...rules, speech.switcher.switching] : rules;
    },
    writerWanted: () => ctx.config.dictation.rewrite.enabled && ctx.config.dictation.rewriteWriter === "local",
    exporting: () => p.exports.runningCount() > 0,
  };
}

/** Stops every feature. */
function disposeAll(p: {
  shortcuts: { unregisterAll(): void };
  reading: { dispose(): void };
  exports: { dispose(): void };
  updates: { dispose(): void };
  tray: { dispose(): void };
  dictation: { dispose(): unknown };
  transcripts: { dispose(): unknown };
  meetings: { dispose(): void };
}): void {
  p.meetings.dispose();
  p.shortcuts.unregisterAll();
  p.reading.dispose();
  p.exports.dispose();
  p.updates.dispose();
  p.tray.dispose();
  void p.dictation.dispose();
  void p.transcripts.dispose();
}

/**
 * Everything beyond the server and the main window: global shortcuts, reading (with its hidden audio page), toasts,
 * exports, updates and the tray. `handlers` are the IPC methods these features add.
 */
export function setupDesktop(ctx: Ctx, o: DesktopOptions) {
  const { toasts, shown: shownToasts } = createDesktopToasts(ctx, o.test);
  const reading = createReading(ctx, toasts, (r) => {
    tray.refresh();
    automation.onReader(r);
  });
  const exports = createExports(ctx, toasts, {
    parent: o.parent,
    workerFile: new URL("./mp3-worker.js", `file://${path.resolve(o.distDir)}/`),
    onChange: () => tray.refresh(),
    runtime: o.exportRuntime,
    slot: o.exportSlot,
  });
  const automation = desktopAutomation(ctx, { reading, exports, dictation: () => dictation });
  let installedByTest = 0;
  const stopWork = () => stopForRestart(reading, exports);
  const updates = createUpdates(ctx, toasts, () => tray.refresh(), stopWork, __TEST_CODE__ && o.fakeUpdate ? () => fakeUpdater(o.fakeUpdate!, () => void installedByTest++) : undefined);
  const shortcuts = setupShortcuts(
    ctx,
    shortcutActions(reading, () => ctx.showWindow()),
    o.test,
  );
  let duckingBlocked = false;
  // The dictation service reaches the tray only through this callback, so the tray can be built after it.
  const dictation = new DictationService(
    ctx,
    {
      ...o.dictation,
      distDir: o.distDir,
      parent: o.parent,
      test: o.test,
      onRewriteFailure: rewriteAnnouncer(toasts, { copy: (text) => clipboard.writeText(text), fixKey: (provider) => (ctx.showWindow(), ctx.sendUi({ type: "fix-key", provider })) }),
      onSpeechFailure: speechAnnouncer(toasts, (provider) => (ctx.showWindow(), ctx.sendUi({ type: "fix-key", provider, speech: true }))),
      duckingBlocked: () => duckingBlocked,
    },
    () => tray.refresh(),
  );
  setHudReduceMotion(ctx.config.reduceMotion);
  const notes = transcriptNotes({ on: () => ctx.config.transcripts.notes, writer: "OpenAI", complete: (s, u, sig) => o.voiceChat.complete(s, u, sig) });
  let meetings: Meetings | undefined;
  const transcripts = setupTranscripts(ctx, { distDir: o.distDir, parent: o.parent, dictation, test: o.test, notes, onChanged: () => meetings?.libraryChanged() });
  const announce = meetingAnnouncer(ctx, toasts);
  let shownSecond = -1;
  meetings = setupMeetings({
    page: o.meetingPage,
    parent: o.parent,
    fake: !!o.fakeMeeting,
    library: transcripts.core,
    language: () => ctx.config.transcripts.language,
    ports: {
      pauseReading: () => {
        reading.controller.block(true);
        ctx.sendUi({ type: "pause" }); // a voice preview playing in the window
      },
      setDuckingBlocked: (on) => void (duckingBlocked = on),
    },
    onState: (s, active) => {
      if (s.state === "recording") {
        tray.refreshPanel(); // its timer
        const second = Math.floor(s.elapsedMs / 1000);
        if (second !== shownSecond) {
          shownSecond = second;
          tray.refresh(); // the time in the tooltip
        }
      }
      // "The recording continues" is no longer true once it stops.
      if (s.state !== "recording" && s.state !== "starting" && ctx.state.activity.some((a) => a.tag?.startsWith("meeting-live:"))) {
        ctx.state.activity = ctx.state.activity.filter((a) => !a.tag?.startsWith("meeting-live:"));
        ctx.publish();
      }
      if (active === !!ctx.state.meetingRecording) return;
      ctx.state.meetingRecording = active;
      if (!active) reading.controller.block(false);
      tray.refresh();
      ctx.publish();
    },
    onSilent: announce.silent,
    onTranscriptReady: announce.ready,
    warn: (t, d) => ctx.log.warn(t, d),
  });
  const tray = setupTray(ctx, { reading, exports, updates, dictation, meetings, notice: o.trayNotice, requestQuit: o.requestQuit, retryEngine: o.retryEngine });
  Object.assign(ctx.state, { reader: IDLE_READER, update: ctx.state.update ?? UPDATE_UNSUPPORTED });
  wireDictation(o.parent, dictation);

  return {
    handlers: desktopHandlers({ reading, exports, updates, shortcuts, extension: createExtensionInstall(ctx, { test: o.test }), storage: storageDeps(ctx, o, { dictation, exports }) }),
    /** What scripts and AI apps may do; the server calls it. */
    automation: automation.host,
    /** Live transcription for other apps on the engine dictation holds. */
    streams: desktopStreams(ctx, { stt: dictation.stt, dictation: () => dictation }),
    /** Called by the IPC layer: is this webContents our audio page? */
    ownsWindow: (c: Electron.WebContents) => reading.owns(c),
    /** Stores the settings of one feature area through the feature that owns it. */
    patchArea: areaPatcher({ speech: dictation.speech, transcripts }),
    /** Reacts to a Settings change. */
    onConfigPatch: (patch: ConfigPatch) => {
      if (patch.reduceMotion !== undefined) setHudReduceMotion(patch.reduceMotion);
      if (patch.language !== undefined) void applyLanguage(patch.language, app.getPreferredSystemLanguages()).then(() => tray.refresh());
    },
    dictation,
    onEngineState: engineAnnouncer(ctx, toasts),
    onWindowHidden: () => {
      void dictation.mic.setMeter(false); // hidden or minimized: the level meter lets go of the microphone at once
      const s = meetings.state();
      if (s.state === "recording") announce.stillRecording(s.meetingId);
    },
    meetings,
    /** A dictation is recording or an export is running: a quit would lose it (owner ruling K13; a reading alone does not ask). */
    busy: () => dictation.speech.view().recording || meetings.active() || exports.runningCount() > 0,
    /** Which of the two is running, for the rows of the quit dialog (K13). */
    busyDetail: () => ({ recording: dictation.speech.view().recording, exporting: exports.runningCount() > 0, meeting: meetings.active() }),
    refreshTray: () => tray.refresh(),
    /** The system would not create the tray icon. */
    trayMissing: () => tray.failed(),
    flushDictation: () => dictation.flush(),
    dispose: () => disposeAll({ shortcuts, reading, exports, updates, tray, dictation, transcripts, meetings }),
    testHook: () => desktopTestHook({ shortcuts, shownToasts, tray, reading, dictation, transcripts, installs: () => installedByTest, unloadEngine: o.unloadEngine }),
  };
}
