import { app, BrowserWindow, ipcMain, Menu, nativeTheme, safeStorage } from "electron";
import { mkdir } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { setSystemDialogSink } from "./system-dialogs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modelsDirFor, modelsReadOnly, userDataDir } from "./user-data";
import { ExportSlot, makeRootRuntime } from "./effect";
import { channel, METHODS, type Activity, type AppState, type Method } from "../shared/ipc";
import { ARGS } from "../shared/schemas";
import { findDeepLink, handleDeepLink, type DeepLink } from "../shared/deeplink";
import { IDLE_READER } from "../shared/reader";
import { UPDATE_UNSUPPORTED } from "../shared/updates";
import { DEFAULT_SHORTCUTS } from "../shared/shortcuts";
import { appMenuTemplate } from "./app-menu";
import { setModelsReadOnly, setProcessSpawner } from "@speakkit/engine";
import { utilityChannel } from "./utility-host";
import { droppedNotices, openConfig } from "./config";
import { setupDesktop } from "./desktop";
import { frameBatch } from "./frame-batch";
import { createAppHandlers, type HandlerDeps } from "./handlers";
import { watchSettings } from "./settings-watch";
import { createNoticeCenter } from "./tray-notice";
import { claimInstance, registerProtocol } from "./instance";
import { isLaunchAtLogin, launchNeedsApproval, repairLoginItem, startsHidden } from "./login-item";
import { registerValidatedIpc } from "./ipc-register";
import { setupLibrary } from "./library";
import { watchCrashes } from "./crash-log";
import { initLog, logEvent } from "./log";
import { listenDevReload } from "./dev-state";
import { loadState } from "./window-state";
import { devDir, rendererUrl } from "./renderer-page";
import { enableDevIcons } from "./icon";
import { MainWindow } from "./main-window";
import { emptyPairing } from "./pairing";
import { watchPairingActivity, watchPower } from "./watchers";
import { startPort } from "./ports";
import { ServerApi } from "./server-api";
import { settingsChangeDeps } from "./settings-deps";
import { createRewriteProviders, flushBeforeQuit, sttWorkerUrl, writerWorkerUrl, type RewriteFailureReason } from "./dictation";
import { engineWorkerUrl, ServerRuntime } from "./server-lifecycle";
import { testEnv, fakeMicSwitches } from "./test-env";
import { createMicOwners } from "./mic-owners";
import { keyStores } from "./voice-chat/key-store";
import { createVoiceChat } from "./voice-chat/service";

const here = path.dirname(fileURLToPath(import.meta.url));
const test = testEnv();
setProcessSpawner(utilityChannel);

// Tests (and portable installs) isolate all state under one directory; this also scopes the single-instance lock.
// Otherwise a fixed directory per build: an unpackaged (dev) run has its own folder and never reads or writes the installed app's data.
app.setPath("userData", userDataDir({ env: process.env, packaged: app.isPackaged, appData: app.getPath("appData") }));
// The UI is plain CSS: skip the GPU process (about 100 MB private) and let Chromium rasterize in software.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("in-process-gpu");
app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");
// A wav file the microphone window records instead of a device (dictation end-to-end run).
fakeMicSwitches(test.fakeMic);
const dataDir = app.getPath("userData");
await mkdir(dataDir, { recursive: true });
const log = initLog(dataDir);
watchCrashes(app);
logEvent("info", "app.start", { ctx: { version: app.getVersion(), packaged: app.isPackaged, platform: process.platform, electron: process.versions.electron } });
// The folder chosen in the disk-full dialog, read straight from config.json because the config loads later than the models folder is needed.
const savedModelsFolder = (() => {
  try {
    const j = JSON.parse(readFileSync(path.join(dataDir, "config.json"), "utf8")) as { modelsFolder?: unknown; config?: { modelsFolder?: unknown } };
    const f = j.modelsFolder ?? j.config?.modelsFolder;
    return typeof f === "string" ? f : "";
  } catch {
    return ""; // no config yet, or one the loader will repair: the default folder
  }
})();
const modelsDir = modelsDirFor({
  env: savedModelsFolder && !process.env.SPEAKKIT_MODELS_DIR ? { ...process.env, SPEAKKIT_MODELS_DIR: savedModelsFolder } : process.env,
  packaged: app.isPackaged,
  appData: app.getPath("appData"),
  dataDir,
  hasModels: (d) => existsSync(path.join(d, "stt")) && readdirSync(d).length > 0,
});
setModelsReadOnly(modelsDir, modelsReadOnly({ packaged: app.isPackaged, appData: app.getPath("appData"), modelsDir }));
const logsDir = path.join(dataDir, "logs");

const sttWorker = await sttWorkerUrl(here);
const writerWorker = await writerWorkerUrl(here);
const devData = devDir();
if (devData) {
  app.setAppUserModelId("app.speakkit.desktop.dev"); // its own taskbar group, apart from the installed app
  enableDevIcons();
}
await loadState(app.getPath("userData"));
const store = await openConfig(dataDir);
const config = store.config;

const state: AppState = {
  version: app.getVersion(),
  platform: process.platform,
  port: 0,
  token: "",
  health: null,
  serverError: null,
  config,
  launchAtLogin: false,
  launchNeedsApproval: false,
  onBattery: false,
  pairing: emptyPairing(),
  activity: [],
  reader: IDLE_READER,
  shortcuts: { bindings: { ...DEFAULT_SHORTCUTS }, conflicts: {} },
  update: UPDATE_UNSUPPORTED,
  exports: [],
  exportDir: config.exportPrefs.folder || path.join(app.getPath("music"), "Speak Kit"),
  settingsNotice: store.notice,
  packaged: app.isPackaged,
};

let nextActivityId = 1;
let desktop: ReturnType<typeof setupDesktop> | null = null;
// The window is built after the first activity lines are written (settings that were repaired): until then nobody is looking.
let windowVisible = () => false;
const trayNotices = createNoticeCenter(
  () => desktop?.refreshTray(),
  () => windowVisible(),
);
const addActivity = (kind: Activity["kind"], title: string, body: string, tag?: string) => {
  const older = tag === undefined ? state.activity : state.activity.filter((a) => a.tag !== tag);
  state.activity = [{ id: nextActivityId++, atMs: Date.now(), kind, title, body, ...(tag !== undefined && { tag }) }, ...older].slice(0, 20);
  trayNotices.report(kind, title);
};

const unreadable = (what: string, file: string) =>
  addActivity("error", `${what} could not be read`, `Speak Kit started from defaults. The old file is kept as ${path.basename(file)} in ${path.dirname(file)}.`);
if (store.recovered) unreadable("Settings", store.recovered);
for (const n of droppedNotices(store.dropped)) addActivity("error", n.title, n.body);

const sinks = new Set<(s: AppState) => void>();
const serverApi = new ServerApi(
  () => `http://127.0.0.1:${state.port}`,
  () => state.token,
);
setSystemDialogSink((dialog) => {
  if (dialog.kind !== "model-repair-progress") mainWindow.show(); // progress must not pull the window forward on every tick
  mainWindow.sendUi({ type: "system-dialog", dialog });
});
const mainWindow: MainWindow = new MainWindow(config, {
  onVisible: () => {
    trayNotices.clear();
    if (!performance.getEntriesByName("window:shown").length) performance.mark("window:shown");
    void runtime.refreshHealth();
    publish(); // a hidden window is not sent state; it catches up when it shows
  },
  onHidden: () => (runtime.stopPolling(), desktop?.onWindowHidden()),
  busy: () => desktop?.busy() ?? false,
  busyDetail: () => desktop?.busyDetail() ?? { recording: false, exporting: false, meeting: false },
  trayMissing: () => desktop?.trayMissing() ?? false,
});
windowVisible = () => mainWindow.isVisible();
const micOwners = createMicOwners();
const stores = keyStores(dataDir, safeStorage);
// Removing a key from any dialog (voice chat's too) sets speech to text back to this computer, so a key saved later never turns it on by itself.
for (const id of ["openai", "groq"] as const) {
  const keys = stores[id];
  const remove = keys.remove.bind(keys);
  keys.remove = async () => {
    await remove();
    if (config.dictation.speechWriter !== id) return;
    config.dictation.speechWriter = "local";
    store.save();
  };
}
/** The voice chat's name for the reason the online writer gave. */
function notesKeyError(code: RewriteFailureReason) {
  if (code === "refused") return "key-rejected";
  if (code === "no-credit" || code === "rate-limited") return code;
  return code === "unreachable" ? "offline" : "unavailable";
}
const voiceChat = createVoiceChat({
  // Notes use the model the online rewriter would pick for OpenAI, with the voice chat's own key.
  writerModel: async (key, signal) => {
    const r = await rewriteProviders.writerModel("openai", key, signal);
    if (r.ok) return r;
    return { ok: false, code: notesKeyError(r.code) };
  },
  stores,
  config,
  saveConfig: store.save,
  log,
  baseUrl: test.openaiBaseUrl,
  // Dictation waits while a conversation in the browser holds the microphone.
  ...micOwners.voiceChat(),
});
const rewriteProviders = createRewriteProviders({
  stores,
  baseUrls: { openai: test.openaiBaseUrl && `${test.openaiBaseUrl}/v1` },
  warn: (title, detail) => log.warn(title, detail),
});
const exportSlot = new ExportSlot();
const root = makeRootRuntime({ config: store, log, exports: exportSlot });
const runtime: ServerRuntime = new ServerRuntime({
  state,
  config,
  startPort: startPort(process.env, app.isPackaged),
  dataDir,
  modelsDir,
  engineWorker: await engineWorkerUrl(here),
  log,
  api: serverApi,
  voiceChat: voiceChat.server,
  publish,
  isVisible: () => mainWindow.isVisible(),
  onEngineState: (prev, next, detail) => desktop?.onEngineState(prev, next, detail),
});

/** Many features publish in a burst (an engine event, an export tick, a settings change): the windows get one send per frame. */
const sendState = frameBatch(() => {
  state.launchAtLogin = isLaunchAtLogin();
  state.launchNeedsApproval = launchNeedsApproval();
  mainWindow.sendState(state);
  for (const sink of sinks) sink(state);
});

function publish(): AppState {
  sendState();
  return state;
}

function onDeepLink(link: DeepLink) {
  log.info("deep link", link.kind);
  handleDeepLink(link, {
    ensureServer: () => {
      if (!runtime.server) void runtime.start(state.token || undefined).then(publish);
    },
    showWindow: () => mainWindow.show(),
    navigate: (sub) => mainWindow.sendUi({ type: "nav", page: "settings", sub }),
  });
}

function handlerDeps(): HandlerDeps {
  return {
    state,
    config,
    saveConfig: store.save,
    patchStore: store.patch,
    publish,
    runtime,
    downloads: root,
    mainWindow,
    api: serverApi,
    voiceChat,
    dataDir,
    modelsDir,
    logsDir,
    addActivity,
    onConfigPatch: (patch) => desktop?.onConfigPatch(patch),
    ...settingsChangeDeps(() => desktop),
  };
}

function startDesktop() {
  return setupDesktop(
    {
      state,
      config,
      saveConfig: store.save,
      patchConfig: (p) => store.patch(p),
      publish,
      sinks,
      showWindow: () => mainWindow.show(),
      sendUi: (e) => mainWindow.sendUi(e),
      addActivity,
      server: serverApi,
      log,
      looking: () => mainWindow.isVisible() && mainWindow.isFocused(),
    },
    {
      parent: () => mainWindow.window,
      exportRuntime: root,
      exportSlot,
      distDir: here,
      requestQuit: () => {
        if (!desktop?.busy()) return mainWindow.quit();
        mainWindow.show();
        mainWindow.sendUi({ type: "confirm-quit", ...desktop.busyDetail() });
      },
      retryEngine: () => runtime.retry(),
      unloadEngine: async () => (await runtime.engine?.unload?.()) ?? false,
      test: test.hook,
      fakeUpdate: test.fakeUpdate,
      fakeMeeting: test.fakeMeeting,
      meetingPage: rendererUrl("meeting-recorder.html"),
      trayNotice: () => trayNotices.current(),
      dictation: {
        dataDir,
        modelsDir,
        sttWorker,
        writerWorker,
        micOwner: micOwners.owner,
        micClaim: micOwners.claim,
        pageSite: () => runtime.page.current(),
        providers: rewriteProviders,
      },
      voiceChat,
    },
  );
}

const instance = await claimInstance(dataDir, process.argv, {
  saving: () => undefined,
  cleanup: async () => {
    await desktop?.meetings.shutdown();
    await Promise.all([desktop?.dispose(), runtime.shutdown()]);
  },
});
if (!instance.mayRun) {
  app.quit();
} else {
  instance.announce();
  registerProtocol();
  app.on("second-instance", (...a) => {
    const argv = a[1];
    if (instance.onSecondLaunch(argv, a[3], () => mainWindow.quit())) return;
    const link = findDeepLink(argv);
    if (link) onDeepLink(link);
    else mainWindow.show();
  });
  // macOS delivers speakkit:// links as open-url events, also at launch, before the app is ready.
  let launchLink: DeepLink | null = null;
  app.on("open-url", (e, url) => {
    e.preventDefault();
    const link = findDeepLink([url]);
    if (!link) return;
    if (app.isReady()) onDeepLink(link);
    else launchLink = link;
  });
  // Dock icon clicked while the window is hidden to the menu bar (the activation at launch must not defeat --hidden).
  let booted = false;
  app.on("activate", () => booted && mainWindow.show());
  let notesAsked: Promise<void> | undefined;
  let notesSaved = false;
  app.on("before-quit", (e) => {
    mainWindow.quitting = true;
    // What was typed in a meeting's notes a moment ago is still in the window: it is saved first.
    if (desktop && !notesSaved) {
      e.preventDefault();
      notesAsked ??= desktop.meetings.flushNotes().finally(() => {
        notesSaved = true;
        app.quit();
      });
      return;
    }
    // A meeting that is running or still being added, or notes on their way to the disk: all saved before any window goes away.
    if (desktop?.meetings.active() || desktop?.meetings.pending()) {
      e.preventDefault();
      void desktop.meetings.shutdown().finally(() => app.quit());
    }
  });
  app.on("window-all-closed", () => {
    // With a tray icon the app stays alive in it; on Windows without one nothing could bring a window back, so the app ends (macOS keeps living in the Dock and menu bar).
    if (process.platform === "win32" && desktop?.trayMissing()) app.quit();
  });
  let cleaned = false;
  let flushed = false;
  app.on("will-quit", (e) => {
    // The last dictation may still be being saved: hold the quit for it (at most 3 s), then quit again.
    if (!flushed && desktop) {
      flushed = true;
      return flushBeforeQuit(e, { flush: () => desktop!.flushDictation(), resume: () => app.quit(), warn: (t, d) => log.warn(t, d) });
    }
    if (cleaned) return;
    cleaned = true;
    desktop?.dispose();
    void runtime.shutdown().finally(() => root.dispose());
  });

  app.whenReady().then(async () => {
    performance.mark("main:ready");
    if (devDir()) listenDevReload(() => BrowserWindow.getAllWindows());
    const menu = appMenuTemplate(process.platform);
    Menu.setApplicationMenu(menu && Menu.buildFromTemplate(menu));
    nativeTheme.themeSource = "light"; // Speak Kit has no dark mode
    await setupLibrary({
      dataDir,
      window: () => mainWindow.window,
      target: () => ({ port: state.port, token: state.token }),
      allowLocalUrls: test.allowLocalUrls,
      distDir: here,
      onRecovered: (f) => unreadable("The library", f),
    });
    watchPower({ state, runtime, publish });
    watchPairingActivity({ state, addActivity, publish });
    const appHandlers = createAppHandlers(handlerDeps());
    const settingsWatch = watchSettings(handlerDeps(), store.path, log);
    app.once("will-quit", () => settingsWatch.dispose());
    desktop = startDesktop();
    runtime.attachDesktop(desktop);
    const handlers = { ...appHandlers, ...desktop.handlers } as unknown as Record<Method, (...a: unknown[]) => unknown>;
    registerValidatedIpc<Method>(ipcMain, {
      methods: METHODS,
      channel,
      args: ARGS,
      handler: (m) => handlers[m],
      trusted: (e) => mainWindow.owns(e.sender) || !!desktop?.ownsWindow(e.sender),
    });
    // Test hook: native menus and global key presses cannot be driven from Playwright.
    if (test.hook)
      (globalThis as Record<string, unknown>).__speakkit = {
        marks: () => performance.getEntriesByType("mark").map((m) => ({ name: m.name, at: Math.round(m.startTime) })),
        ...desktop.testHook(),
      };

    if (app.isPackaged) repairLoginItem(); // an update may have moved the program; the entry must start this copy
    const boot = findDeepLink(process.argv) ?? launchLink;
    mainWindow.create(startsHidden(config, process.argv, desktop.trayMissing()) && !boot);
    booted = true;
    await runtime.start(test.token);
    performance.mark("server:listening");
    if (boot?.kind === "pair") mainWindow.sendUi({ type: "nav", page: "settings", sub: "browser" });
    publish();
  });
}
