import * as v from "valibot";
import { DEFAULT_VOICE, DEFAULT_VOICE_CHAT_PROVIDER, DEFAULT_VOICE_CHAT_VOICE, VOICE_CHAT_COMPANIES, VOICE_CHAT_PROVIDERS, VOICE_CHAT_VOICES } from "@speakkit/protocol";
import { normalizeApiKey } from "./voice-chat";
import { UPDATE_ACTIONS } from "./updates";
import { DictationConfigSchema } from "./dictation/settings";
import { TranscriptsConfigSchema } from "./transcripts/settings";
import { EnginesConfigSchema } from "./speech-models/config";
import { DEFAULT_SHORTCUTS, SHORTCUT_IDS, checkAccelerator, normalize } from "./shortcuts";
import { LANGUAGE_CHOICES } from "./i18n";
import { RENDERER_LOG_KINDS, RENDERER_LOG_MAX } from "./log-record";

const UNWRAPPED = new WeakMap<object, v.GenericSchema>();
/** v.fallback that remembers the schema it wraps, so the settings loader can tell which stored fields were invalid. */
function fb<const S extends v.GenericSchema, const F extends v.Fallback<S>>(schema: S, d: F) {
  const wrapped = v.fallback(schema, d);
  UNWRAPPED.set(wrapped, schema);
  return wrapped;
}
export const unwrappedField = (field: object): v.GenericSchema => UNWRAPPED.get(field) ?? (field as v.GenericSchema);

const bool = (d: boolean) => fb(v.boolean(), d);

const accelerator = (id: (typeof SHORTCUT_IDS)[number]) =>
  fb(
    v.pipe(
      v.string(),
      v.check((a) => (a === "" && DEFAULT_SHORTCUTS[id] === "") || checkAccelerator(a) === null),
      v.transform((a) => (a ? normalize(a)! : "")),
    ),
    DEFAULT_SHORTCUTS[id],
  );
const ShortcutsSchema = v.object({
  "read-selection": accelerator("read-selection"),
  "play-pause": accelerator("play-pause"),
  "open-app": accelerator("open-app"),
});

const EXPORT_FORMATS = ["wav", "mp3"] as const;
export const MP3_KBPS = [128, 192, 256] as const;
const ExportPrefsSchema = fb(
  v.object({
    format: fb(v.picklist(EXPORT_FORMATS), "mp3"),
    mp3Kbps: fb(v.picklist(MP3_KBPS), 192),
    folder: fb(v.pipe(v.string(), v.maxLength(1024)), ""),
  }),
  { format: "mp3", mp3Kbps: 192, folder: "" },
);
export type ExportPrefs = v.InferOutput<typeof ExportPrefsSchema>;

export const APPEARANCES = ["system", "light"] as const;
export const UPDATE_CHANNELS = ["stable", "early"] as const;

const WhatsNewSchema = v.object({
  version: fb(v.pipe(v.string(), v.maxLength(64)), ""),
  notes: fb(v.array(v.pipe(v.string(), v.maxLength(200))), []),
});

/** Persisted config (userData/config.json). Every field falls back to its default so a hand-edited or old file never breaks startup. */
export const ConfigSchema = v.object({
  setupDone: bool(false),
  /** A launch at login stays in the tray instead of opening the window. */
  startInTray: bool(true),
  /** No app toasts; the bell still gets a line. Dictation feedback is never muted. */
  doNotDisturb: bool(false),
  /** Forces the reduced-motion styles. */
  reduceMotion: bool(false),
  /** Folder for the models, from the disk-full dialog; empty keeps the default. Read at start. */
  modelsFolder: fb(v.pipe(v.string(), v.maxLength(1024)), ""),
  setupSkipped: bool(false),
  /** The setup step the person was on when the window closed, so setup resumes there. */
  // Files written by the five-step setup hold 0-4; 3 and 4 map onto the last step. 0-2 stay as they are: the three steps save their own number, and reading 2 back as 1 would reopen the model step for someone who was on the browser step.
  setupStep: fb(
    v.pipe(
      v.picklist([0, 1, 2, 3, 4]),
      v.transform((n): 0 | 1 | 2 => (n >= 2 ? 2 : (n as 0 | 1))),
    ),
    0,
  ),
  language: fb(v.picklist(LANGUAGE_CHOICES), "system"),
  appearance: fb(v.picklist(APPEARANCES), "system"),
  /** The browser last used to open the extensions page. */
  extensionBrowser: fb(v.pipe(v.string(), v.maxLength(32)), ""),
  updateChannel: fb(v.picklist(UPDATE_CHANNELS), "stable"),
  appliedMigrations: fb(v.array(v.pipe(v.string(), v.maxLength(64))), []),
  configVersion: fb(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
  /** The notes of the update that was downloaded last, for the What is new page once that version runs. */
  whatsNew: fb(WhatsNewSchema, () => v.parse(WhatsNewSchema, {})),
  shortcuts: fb(ShortcutsSchema, v.parse(ShortcutsSchema, {})),
  exportPrefs: ExportPrefsSchema,
  // Saved ids of the form `cb_` plus 8 hex digits name voices that no longer exist; they become the default voice.
  voice: fb(v.pipe(v.string(), v.minLength(1), v.maxLength(64), v.regex(/^(?!cb_[0-9a-f]{8}$)/)), DEFAULT_VOICE),
  speed: fb(v.pipe(v.number(), v.minValue(0.5), v.maxValue(3)), 1),
  voiceChatVoice: fb(v.picklist(VOICE_CHAT_VOICES), DEFAULT_VOICE_CHAT_VOICE),
  voiceChatProvider: fb(v.picklist(VOICE_CHAT_PROVIDERS), DEFAULT_VOICE_CHAT_PROVIDER),
  dictation: fb(DictationConfigSchema, v.parse(DictationConfigSchema, {})),
  transcripts: fb(TranscriptsConfigSchema, v.parse(TranscriptsConfigSchema, {})),
  engines: fb(EnginesConfigSchema, v.parse(EnginesConfigSchema, {})),
});
export type Config = v.InferOutput<typeof ConfigSchema>;

/** Parse whatever is on disk into a full Config; bad or missing fields take their defaults. */
export const parseConfig = (raw: unknown): Config => v.parse(ConfigSchema, raw && typeof raw === "object" ? raw : {});

/** The renderer may change these keys only. */
export const ConfigPatchSchema = v.partial(
  v.strictObject({
    setupDone: v.boolean(),
    startInTray: v.boolean(),
    doNotDisturb: v.boolean(),
    reduceMotion: v.boolean(),
    modelsFolder: v.pipe(v.string(), v.maxLength(1024)),
    setupSkipped: v.boolean(),
    setupStep: v.picklist([0, 1, 2]),
    language: v.picklist(LANGUAGE_CHOICES),
    appearance: v.picklist(APPEARANCES),
    updateChannel: v.picklist(UPDATE_CHANNELS),
    exportPrefs: ExportPrefsSchema,
    voice: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    speed: v.pipe(v.number(), v.minValue(0.5), v.maxValue(3)),
  }),
);
export type ConfigPatch = v.InferOutput<typeof ConfigPatchSchema>;

const ShortcutIdSchema = v.picklist(SHORTCUT_IDS);
const ReaderCommandSchema = v.variant("type", [
  v.object({ type: v.picklist(["toggle", "pause", "resume", "stop", "replay"]) }),
  v.object({ type: v.literal("step"), by: v.picklist([-1, 1]) }),
  v.object({ type: v.literal("skip"), ms: v.picklist([-10_000, 10_000]) }),
]);
const ExportOptionsSchema = v.object({
  text: v.pipe(v.string(), v.minLength(1), v.maxLength(200_000)),
  voice: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  speed: v.pipe(v.number(), v.minValue(0.5), v.maxValue(3)),
  format: v.picklist(EXPORT_FORMATS),
  mp3Kbps: v.picklist(MP3_KBPS),
  dir: v.pipe(v.string(), v.maxLength(1024)),
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(120)),
  conflict: v.optional(v.picklist(["replace", "keep-both"])),
});

const EXTERNAL_LINKS = ["webstore", "release-notes", "issues", "security", "openai-key", "groq-key", "google-key", "openai-data", "groq-data"] as const;
const OPEN_PATHS = ["models", "logs", "data"] as const;
/** Whose key a voice chat call is about; left out it is OpenAI's. */
const company = v.optional(v.picklist(VOICE_CHAT_COMPANIES), "openai");

/** Argument tuple schema per IPC method. Main validates every call with these before running the handler. */
export const ARGS = {
  state: v.tuple([]),
  applySettings: v.tuple([v.record(v.pipe(v.string(), v.maxLength(80)), v.unknown())]),
  setLaunchAtLogin: v.tuple([v.boolean()]),
  retryEngine: v.tuple([]),
  downloadModel: v.tuple([]),
  voices: v.tuple([]),
  preview: v.tuple([v.pipe(v.string(), v.minLength(1), v.maxLength(64)), v.pipe(v.string(), v.minLength(1), v.maxLength(5000)), v.optional(v.pipe(v.number(), v.minValue(0.5), v.maxValue(3)))]),
  copy: v.tuple([v.pipe(v.string(), v.maxLength(10_000))]),
  openExternal: v.tuple([v.picklist(EXTERNAL_LINKS)]),
  openPath: v.tuple([v.picklist(OPEN_PATHS)]),
  storage: v.tuple([]),
  storageItems: v.tuple([]),
  deleteStorageItem: v.tuple([v.pipe(v.string(), v.minLength(1), v.maxLength(80))]),
  hideWindow: v.tuple([]),
  quit: v.tuple([]),
  setShortcut: v.tuple([ShortcutIdSchema, v.pipe(v.string(), v.maxLength(64))]),
  reader: v.tuple([ReaderCommandSchema]),
  readerStarted: v.tuple([v.pipe(v.number(), v.integer()), v.pipe(v.number(), v.integer())]),
  readerDone: v.tuple([v.pipe(v.number(), v.integer()), v.pipe(v.number(), v.integer())]),
  updateAction: v.tuple([v.picklist(UPDATE_ACTIONS)]),
  exportCheck: v.tuple([v.pipe(v.string(), v.maxLength(1024)), v.pipe(v.string(), v.maxLength(120)), v.picklist(EXPORT_FORMATS)]),
  exportStart: v.tuple([ExportOptionsSchema]),
  exportCancel: v.tuple([v.pipe(v.string(), v.maxLength(64))]),
  exportReveal: v.tuple([v.pipe(v.string(), v.maxLength(1024)), v.boolean()]),
  pickFolder: v.tuple([v.pipe(v.string(), v.maxLength(1024))]),
  extensionState: v.tuple([]),
  openExtensionsPage: v.tuple([v.pipe(v.string(), v.minLength(1), v.maxLength(32))]),
  copyExtensionPath: v.tuple([]),
  showExtensionFolder: v.tuple([]),
  voiceChatStatus: v.tuple([company]),
  // The key is trimmed and checked for its shape here; a call with anything else is refused before a handler runs, and the error never repeats it.
  voiceChatSetKey: v.pipe(
    v.tuple([v.pipe(v.string(), v.maxLength(1000), v.trim()), company]),
    v.check(([key, of]) => normalizeApiKey(key, of) !== null, "not the shape of a key"),
  ),
  voiceChatRemoveKey: v.tuple([company]),
  voiceChatTestKey: v.tuple([company]),
  diagnosticsLog: v.tuple([v.pipe(v.number(), v.integer(), v.minValue(0))]),
  logEvent: v.tuple([
    v.strictObject({
      kind: v.picklist(RENDERER_LOG_KINDS),
      message: v.pipe(v.string(), v.maxLength(RENDERER_LOG_MAX)),
      stack: v.optional(v.pipe(v.string(), v.maxLength(RENDERER_LOG_MAX))),
      source: v.optional(v.pipe(v.string(), v.maxLength(200))),
    }),
  ]),
  dismissSettingsNotice: v.tuple([]),
  micAccess: v.tuple([]),
  openSystemSettings: v.tuple([v.picklist(["microphone", "login-items"])]),
  chooseModelsFolder: v.tuple([]),
  repairModel: v.tuple([v.pipe(v.string(), v.maxLength(64))]),
  cancelRepair: v.tuple([v.pipe(v.string(), v.maxLength(64))]),
  uiReady: v.tuple([]),
} as const;
