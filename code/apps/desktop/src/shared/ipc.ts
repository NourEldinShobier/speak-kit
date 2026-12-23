import type { StorageItem } from "./storage-items";
import type { Health, VoiceChatCompany, VoiceList } from "@speakkit/protocol";
import type { DesktopError } from "./errors";
import type { RendererLogEntry } from "./log-record";
import type { Config } from "./schemas";
import type { ExportOptions, ExportTarget, ExportView } from "./export";
import type { ReaderCommand, ReaderState } from "./reader";
import type { Bindings, ShortcutConflict, ShortcutId } from "./shortcuts";
import type { UpdateAction, UpdateState } from "./updates";
import type { SystemDialogEvent } from "./system-dialog";
import type { MicAccess } from "./settings/permissions";
import type { SettingsNotice } from "./settings/settings-file";
import type { VoiceChatKeyStatus, VoiceChatSaveResult, VoiceChatTestResult } from "./voice-chat";

export type { Config, ConfigPatch } from "./schemas";

/** The answer to a change of settings made through the one validator. */
export type SettingsResult = { ok: true } | { ok: false; message: string; shortcut?: Extract<ShortcutResult, { ok: false }> };

export const PAGES = ["home", "meetings", "library", "voices", "voice-chat", "dictation", "vocabulary", "history", "shortcuts", "browser", "privacy", "general"] as const;
export const SETTINGS_SUBS = ["general", "shortcuts", "accessibility", "storage", "privacy", "browser", "whatsnew", "about"] as const;
export type Page = (typeof PAGES)[number];
/** The two tabs of the Dictation page. */
export type DictationTab = "settings" | "models";
export type SettingsSub = (typeof SETTINGS_SUBS)[number];

/** One line in the bell: something that happened while the user may not have been looking. */
export interface Activity {
  id: number;
  atMs: number;
  kind: "error" | "pair" | "info" | "export" | "update" | "reading";
  title: string;
  body: string;
  /** A new line with the same tag replaces this one; "meeting-live:" lines leave when the recording stops. */
  tag?: string;
}

/** Last authenticated call from a browser extension (seen by the server's request channel). */
export interface Pairing {
  firstSeenMs: number | null;
  lastSeenMs: number | null;
  origin: string | null;
  /** The extension build each browser last reported, by browser name as the browser calls itself. */
  clients?: Record<string, { version: string; lastSeenMs: number }>;
}

export interface AppState {
  version: string;
  platform: string;
  /** Port the server really listens on (0 while starting or failed). */
  port: number;
  token: string;
  health: Health | null;
  serverError: DesktopError | null;
  config: Config;
  launchAtLogin: boolean;
  /** macOS only: Login Items has Speak Kit waiting for the person to approve it in System Settings. */
  launchNeedsApproval: boolean;
  onBattery: boolean;
  /** A meeting is being recorded (from Start until its files are closed). */
  meetingRecording?: boolean;
  pairing: Pairing;
  activity: Activity[];
  reader: ReaderState;
  shortcuts: { bindings: Bindings; conflicts: Partial<Record<ShortcutId, ShortcutConflict>> };
  update: UpdateState;
  exports: ExportView[];
  /** Folder the export dialog starts in. */
  exportDir: string;
  /** Bad settings repaired at start, or a file from a newer app; shown as a banner in Settings until dismissed. */
  settingsNotice: SettingsNotice | null;
  /** False when running from source: no installer, no updates, no bundled extension. */
  packaged: boolean;
}

export interface PreviewAudio {
  sampleRate: number;
  chunks: Int16Array[];
}

export interface StorageInfo {
  modelsDir: string;
  logsDir: string;
  modelsBytes: number;
  /** Exports and OCR language data. */
  cacheBytes: number;
  logsBytes: number;
  otherBytes: number;
  /** Size of the disk that holds the data folder; 0 when it cannot be read. */
  diskBytes: number;
}

export type ShortcutResult = { ok: true } | { ok: false; error: DesktopError; conflict?: ShortcutConflict };

export interface ExtensionInfo {
  /** False while main still copies the extension; `folder` and the actions wait for it. */
  ready: boolean;
  folder: string | null;
  /** The copy failed, as opposed to a build without an extension. */
  failed: boolean;
  browsers: { id: string; name: string }[];
  /** The browser to preselect: the last one used, else the system's, else Chrome or Edge. */
  selected: string | null;
  connected: boolean;
  /** Per detected browser: up to date, updating, needs one click, not installed. Absent until the folder is ready. */
  statuses?: { id: string; state: "up-to-date" | "updating" | "needs-click" | "not-installed"; step?: "load-folder" | "reload-extension" }[];
  /** The folder could not be replaced (code); the older build in it still works and the app retries at its next start. */
  stale?: string;
}
/** What copying or showing the folder did; "missing" is a folder or manifest.json that is gone, for example an extension that was never built. */
export type ExtensionAction = { ok: true } | { ok: false; reason: "missing" };
export type ExtensionOpen = { ok: true } | { ok: false; error: DesktopError };

export type ExternalLink = "webstore" | "release-notes" | "issues" | "security" | "openai-key" | "groq-key" | "google-key" | "openai-data" | "groq-data";
export type OpenPath = "models" | "logs" | "data";

/** Main to renderer, besides the state stream. */
export type UiEvent =
  | { type: "nav"; page: Page | "settings"; sub?: SettingsSub; tab?: DictationTab }
  /** `speech`: open the speech to text dialog, not the tidying one. */
  | { type: "fix-key"; provider: "openai" | "groq"; speech?: true }
  /** The tray panel asked to record a meeting: the Meetings page opens with the start dialog. Not sent while one is being recorded. */
  | { type: "record-meeting" }
  /** A notice or the tray leads to one meeting on the Meetings page: by its id in the library or, with `recording`, to the recording page of `MeetingState.meetingId`. */
  | { type: "open-meeting"; id: string; recording?: true }
  | { type: "confirm-quit"; recording?: boolean; exporting?: boolean; meeting?: boolean }
  | { type: "system-dialog"; dialog: SystemDialogEvent }
  | { type: "pause" }
  | { type: "export"; text?: string }
  /** To the hidden audio page, which owns the audio output. */
  | { type: "chunk"; epoch: number; index: number; audio: PreviewAudio }
  | { type: "player"; op: "pause" | "resume" | "flush" };

/** The only surface the renderer gets (window.speakkit). Every call is an ipcMain.handle on `speakkit:<name>`, validated with ARGS in schemas.ts. */
export interface Api {
  state(): Promise<AppState>;
  /** A change of settings from a Settings page: checked by the settings registry. Keys are `voice`, `speed`... or `dictation.<key>`. */
  applySettings(change: Record<string, unknown>): Promise<SettingsResult>;
  setLaunchAtLogin(on: boolean): Promise<AppState>;
  retryEngine(): Promise<AppState>;
  /** Starts the model download (and load) when it is not on disk yet. Idempotent. */
  downloadModel(): Promise<AppState>;
  voices(): Promise<VoiceList>;
  preview(voice: string, text: string, speed?: number): Promise<PreviewAudio>;
  copy(text: string): Promise<void>;
  openExternal(link: ExternalLink): Promise<void>;
  openPath(which: OpenPath): Promise<void>;
  storage(): Promise<StorageInfo>;
  /** Stops the engine and deletes the downloaded model, OCR data and exports. The library and settings stay. */
  /** The "Free up space" list, and deleting one of its items by id; main refuses items in use. */
  storageItems(): Promise<StorageItem[]>;
  deleteStorageItem(id: string): Promise<StorageItem[]>;
  hideWindow(): Promise<void>;
  /** Really quits (after the renderer's confirmation dialog). */
  quit(): Promise<void>;
  setShortcut(id: ShortcutId, accelerator: string): Promise<ShortcutResult>;
  /** Controls the current reading (shortcuts, tray, media controls). */
  reader(cmd: ReaderCommand): Promise<void>;
  /** The audio page reports what its audio output is doing. */
  readerStarted(epoch: number, index: number): Promise<void>;
  readerDone(epoch: number, index: number): Promise<void>;
  updateAction(action: UpdateAction): Promise<AppState>;
  exportCheck(dir: string, name: string, format: "wav" | "mp3"): Promise<ExportTarget>;
  exportStart(options: ExportOptions): Promise<ExportView>;
  exportCancel(id: string): Promise<void>;
  /** Opens the folder of a finished export, or the file itself. Only paths of exports from this session are accepted. */
  exportReveal(path: string, open: boolean): Promise<void>;
  pickFolder(current: string): Promise<string | null>;
  /** The extension folder, the installed browsers and whether the extension has called. `folder` is null when this build has no extension. */
  extensionState(): Promise<ExtensionInfo>;
  /** Starts that detected browser on its extensions page. Only a click may call it. */
  openExtensionsPage(browserId: string): Promise<ExtensionOpen>;
  copyExtensionPath(): Promise<ExtensionAction>;
  showExtensionFolder(): Promise<ExtensionAction>;
  /** Experimental: starts an operating-system drag of the extension folder. */
  /** Voice chat key of a company (OpenAI when left out): only whether one is saved. The key itself never comes back to the renderer. */
  voiceChatStatus(company?: VoiceChatCompany): Promise<VoiceChatKeyStatus>;
  /** Encrypts the key with the operating system and stores it; refused when the computer cannot encrypt. A Google key is tested first and saved only when it works. */
  voiceChatSetKey(key: string, company?: VoiceChatCompany): Promise<VoiceChatSaveResult>;
  voiceChatRemoveKey(company?: VoiceChatCompany): Promise<VoiceChatKeyStatus>;
  /** Asks the company whether the saved key is accepted. */
  voiceChatTestKey(company?: VoiceChatCompany): Promise<VoiceChatTestResult>;
  /** The log lines since the last read; `lines` is null when the file did not grow, so the view stays as it is. */
  diagnosticsLog(sinceSize: number): Promise<{ size: number; lines: string[] | null }>;
  /** A window reports an uncaught error, an unhandled rejection or a React boundary catch; main writes it to the log (rate limited, 2 KB per field). */
  logEvent(entry: RendererLogEntry): Promise<void>;
  dismissSettingsNotice(): Promise<AppState>;
  micAccess(): Promise<MicAccess>;
  /** Opens the operating system page where the microphone permission is changed; false when this system has none. */
  openSystemSettings(which: "microphone" | "login-items"): Promise<boolean>;
  /** Asks for a folder for the models and keeps it for the next start; null when cancelled. */
  chooseModelsFolder(): Promise<string | null>;
  /** Deletes the model file and downloads it again, reporting progress as system-dialog events. */
  repairModel(id: string): Promise<void>;
  cancelRepair(id: string): Promise<void>;
  onState(cb: (s: AppState) => void): () => void;
  onUi(cb: (e: UiEvent) => void): () => void;
  /** The screens listen for UI events: what waited for them is sent now. */
  uiReady(): Promise<void>;
}

export const METHODS = [
  "state",
  "applySettings",
  "setLaunchAtLogin",
  "retryEngine",
  "downloadModel",
  "voices",
  "preview",
  "copy",
  "openExternal",
  "openPath",
  "storage",
  "storageItems",
  "deleteStorageItem",
  "hideWindow",
  "quit",
  "setShortcut",
  "reader",
  "readerStarted",
  "readerDone",
  "updateAction",
  "exportCheck",
  "exportStart",
  "exportCancel",
  "exportReveal",
  "pickFolder",
  "extensionState",
  "openExtensionsPage",
  "copyExtensionPath",
  "showExtensionFolder",
  "voiceChatStatus",
  "voiceChatSetKey",
  "voiceChatRemoveKey",
  "voiceChatTestKey",
  "diagnosticsLog",
  "logEvent",
  "dismissSettingsNotice",
  "micAccess",
  "openSystemSettings",
  "chooseModelsFolder",
  "repairModel",
  "cancelRepair",
  "uiReady",
] as const;
export type Method = (typeof METHODS)[number];
export const STATE_EVENT = "speakkit:state";
export const UI_EVENT = "speakkit:ui";
export const channel = (m: string) => `speakkit:${m}`;
