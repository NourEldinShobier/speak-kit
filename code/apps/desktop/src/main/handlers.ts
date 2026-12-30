import type { ActivityEntry } from "./context";
import { statfs } from "node:fs/promises";
import { at } from "../shared/i18n";
import { clipboard, dialog, shell } from "electron";
import { isModelsReadOnly } from "@speakkit/engine";
import { checkModelsFolder, createSystemDialogHandlers } from "./system-dialogs";
import { mkdir } from "node:fs/promises";
import { dirSize } from "./downloads";
import { Effect } from "effect";
import { DownloadsService, runApp, type DownloadsRuntime } from "./effect";
import { setLaunchAtLogin } from "./login-item";
import { rendererLog } from "./renderer-log";
import type { AreaName } from "../shared/control/settings-registry";
import type { Api, AppState, ExternalLink, Method, StorageInfo } from "../shared/ipc";
import type { DictationStatus } from "../shared/dictation/contract";
import type { DictationPatch } from "../shared/dictation/settings";
import type { Config, ConfigPatch } from "../shared/schemas";
import type { MainWindow } from "./main-window";
import { applyChange, type ChangeTargets } from "./settings-change";
import { SETTINGS_LINKS, createSettingsHandlers } from "./settings-handlers";
import type { ServerApi } from "./server-api";
import type { ServerRuntime } from "./server-lifecycle";
import { voiceChatHandlers } from "./voice-chat/handlers";
import type { VoiceChat } from "./voice-chat/service";

export interface HandlerDeps {
  downloads: DownloadsRuntime;
  state: AppState;
  config: Config;
  saveConfig(): void;
  /** The settings store's validated, atomic, rolled-back change (ConfigStore.patch). */
  patchStore(patch: ConfigPatch, apply?: (patch: ConfigPatch) => void): void;
  publish(): AppState;
  runtime: ServerRuntime;
  mainWindow: MainWindow;
  api: ServerApi;
  voiceChat: VoiceChat;
  dataDir: string;
  modelsDir: string;
  logsDir: string;
  addActivity(entry: ActivityEntry): void;
  /** Settings changes the desktop features react to (the language, the tray menu). */
  onConfigPatch(patch: ConfigPatch): void;
  /** Dictation settings, stored by the dictation feature; the shortcut it clashes with when refused. */
  patchDictation(patch: DictationPatch): Promise<DictationStatus["rejected"]>;
  /** The settings of transcripts and engines, stored by the feature that owns them. */
  patchArea(area: AreaName, patch: Record<string, unknown>): Promise<unknown>;
  setShortcut: Api["setShortcut"];
  resetShortcuts(): Promise<unknown>;
}

/** The only addresses the renderer can make the app open. */
const EXTERNAL_URLS: Record<ExternalLink, string> = {
  webstore: "https://chromewebstore.google.com/search/SpeakKit",
  ...SETTINGS_LINKS,
};

/** What a changed setting does besides being stored: the feature that owns it, the window mode. */
function applyConfigChange(d: HandlerDeps, setupWas: boolean) {
  if (d.config.setupDone !== setupWas) d.mainWindow.applyMode();
  return d.publish();
}

async function patchConfig(d: HandlerDeps, patch: ConfigPatch) {
  const setupWas = d.config.setupDone;
  // Validated, written atomically, then the features react; a failure at any step restores the previous settings.
  d.patchStore(patch, d.onConfigPatch);
  return applyConfigChange(d, setupWas);
}

function applyLaunchAtLogin(d: HandlerDeps, on: boolean) {
  setLaunchAtLogin(on);
  return d.publish();
}

const changeTargets = (d: HandlerDeps): ChangeTargets => ({
  patchDictation: d.patchDictation,
  patchApp: (p) => patchConfig(d, p),
  patchArea: d.patchArea,
  setShortcut: d.setShortcut,
  resetShortcuts: d.resetShortcuts,
  setLaunchAtLogin: async (on) => applyLaunchAtLogin(d, on),
  setVoiceChatVoice: (voice) => (d.voiceChat.setVoice(voice), void d.publish()),
  setVoiceChatProvider: (provider) => (d.voiceChat.setProvider(provider), void d.publish()),
});

/** The settings file was edited outside the app: take the new values (they are already in the file, so nothing is saved). */
export function applyExternalConfig(d: HandlerDeps, patch: Partial<Config>) {
  const setupWas = d.config.setupDone;
  Object.assign(d.config, patch);
  d.onConfigPatch(patch as ConfigPatch);
  return applyConfigChange(d, setupWas);
}

const measureModels = (d: HandlerDeps) =>
  Effect.gen(function* () {
    const downloads = yield* DownloadsService;
    return yield* downloads.measure(d.dataDir, d.modelsDir);
  });

async function storageInfo(d: HandlerDeps): Promise<StorageInfo> {
  const [sizes, logsBytes, all] = await Promise.all([runApp(d.downloads, measureModels(d)), dirSize(d.logsDir), dirSize(d.dataDir)]);
  const diskBytes = await statfs(d.dataDir).then(
    (f) => f.blocks * f.bsize,
    () => 0,
  );
  const { modelsBytes, cacheBytes } = sizes;
  // A models folder set by SPEAKKIT_MODELS_DIR lies outside the data folder and is not part of its total.
  const inside = (d.modelsDir.startsWith(d.dataDir) ? modelsBytes : 0) + cacheBytes;
  return { modelsDir: d.modelsDir, logsDir: d.logsDir, modelsBytes, cacheBytes, logsBytes, otherBytes: Math.max(0, all - inside - logsBytes), diskBytes };
}

/** The IPC methods of the app shell: settings, server and engine control, storage. The desktop features add their own. */
export function createAppHandlers(d: HandlerDeps) {
  const { runtime, mainWindow } = d;

  return {
    state: async () => d.publish(),
    applySettings: (change) => applyChange(changeTargets(d), change),
    setLaunchAtLogin: async (on) => applyLaunchAtLogin(d, on),
    retryEngine: () => runtime.retry(),
    uiReady: async () => mainWindow.uiReady(),
    downloadModel: async () => {
      const engine = runtime.engine ?? runtime.createEngine();
      const st = engine.status().state;
      if (st === "missing" || st === "error") runtime.startEngine();
      await runtime.refreshHealth();
      return d.publish();
    },
    voices: () => d.api.voices(),
    preview: async (voice, text, speed = 1) => {
      if (d.state.meetingRecording) throw new Error(at("meeting.noPreview"));
      return d.api.speak({ text, voice, speed });
    },
    copy: async (text) => clipboard.writeText(text),
    openExternal: async (link) => {
      const url = EXTERNAL_URLS[link];
      if (url) await shell.openExternal(url);
    },
    openPath: async (which) => {
      const dir = { models: d.modelsDir, data: d.dataDir, logs: d.logsDir }[which];
      await mkdir(dir, { recursive: true });
      await shell.openPath(dir);
    },
    storage: () => storageInfo(d),
    ...voiceChatHandlers(d.voiceChat),
    ...createSettingsHandlers(d),
    ...createSystemDialogHandlers({
      pickFolder: async () => {
        const r = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
        return r.canceled ? null : (r.filePaths[0] ?? null);
      },
      checkFolder: (dir) => checkModelsFolder(dir, { readOnly: isModelsReadOnly }),
      saveModelsFolder: (dir) => patchConfig(d, { modelsFolder: dir }),
    }),
    logEvent: async (entry) => rendererLog.entry(entry),
    hideWindow: async () => mainWindow.hide(),
    quit: async () => mainWindow.quit(),
  } satisfies Partial<{ [K in Method]: Api[K] }>;
}
