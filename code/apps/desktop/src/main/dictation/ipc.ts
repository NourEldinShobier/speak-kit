import { openMicrophoneSettings } from "./mic-settings";
import { ipcMain } from "electron";
import * as v from "valibot";
import { DICTATION_METHODS, dictationChannel, HUD_ACTION, HUD_POINTER, type DictationMethod } from "../../shared/dictation/channels";
import { DICTATION_ARGS, HudActionSchema, type DictationBridge } from "../../shared/dictation/contract";
import { registerValidatedIpc } from "../ipc-register";
import type { DictationService } from "./service";

type Handlers = Pick<DictationBridge, DictationMethod>;

const providersOf = (d: DictationService) => {
  if (!d.providers) throw new Error("no online writers");
  return d.providers;
};

const handlersOf = (d: DictationService): Handlers => ({
  status: async () => (await d.ready, await d.records.refreshKey(), d.status()),
  setEnabled: (on) => d.setEnabled(on),
  patchSettings: (patch) => d.patchSettings(patch),
  downloadModel: (id) => d.download(id),
  cancelDownload: () => d.cancelDownload(),
  historyList: (search) => d.records.list(search),
  historyCopy: (id) => d.history.copy(id),
  historyRemove: (id) => d.records.remove([id]),
  historyClear: () => d.records.clear(),
  historyRemoveMany: (ids) => d.records.remove(ids),
  micDevices: async () => (await d.ready, await d.mic.list(), d.status()),
  micMeter: async (on) => (await d.ready, d.mic.setMeter(on)),
  retry: () => d.actions.retry(),
  setPaused: async (on) => (await d.ready, d.controls.setPaused(on), d.status()),
  pasteLast: async (id) => (await d.ready, d.controls.pasteLast(id)),
  undoCancel: async () => (await d.ready, d.controls.undoCancel()),
  openSoundSettings: () => d.actions.openSoundSettings(),
  openMicrophoneSettings: () => openMicrophoneSettings(),
  historyRecent: (n) => d.records.recent(n),
  historyUseVersion: (id, vid) => d.records.useVersion(id, vid),
  historyRetranscribe: (id, model, language) => d.records.retranscribe(id, model, language),
  historyCancelRetranscribe: () => d.records.cancelRetranscribe(),
  historyAudio: (id) => d.records.audio(id),
  historyDeleteRecording: (id) => d.records.deleteRecording(id),
  historyExport: () => d.records.export(),
  historyDismissNotice: () => d.records.dismissNotice(),
  vocabImport: () => d.records.vocabImport(),
  vocabExport: (format, text) => d.records.vocabExport(format, text),
  learnButton: async () => (await d.ready, d.controls.learnButton()),
  cancelLearnButton: async () => d.controls.cancelLearnButton(),
  ...writerHandlers(d),
});

/** The writers: which service or model tidies or transcribes, and the saved keys. */
const writerHandlers = (
  d: DictationService,
): Pick<Handlers, "rewriteProviders" | "rewriteTestKey" | "rewriteSaveKey" | "rewriteRemoveKey" | "speechSetWriter" | "rewriteTry" | "rewriteSetWriter"> => ({
  rewriteProviders: async () => providersOf(d).list(d.rewriteWriter, d.speechWriter),
  rewriteTestKey: (id, key) => providersOf(d).testKey(id, key),
  rewriteSaveKey: async (id, key) => {
    const r = await providersOf(d).saveKey(id, key);
    if (r.ok) d.resumeOnlineSpeech();
    return r;
  },
  rewriteRemoveKey: async (id) => {
    await providersOf(d).removeKey(id);
    if (d.rewriteWriter === id) await d.patchSettings({ rewriteWriter: "local" });
    if (d.speechWriter === id) await d.patchSettings({ speechWriter: "local" });
    return providersOf(d).list(d.rewriteWriter, d.speechWriter);
  },
  speechSetWriter: async (writer) => {
    if (writer !== "local") {
      if (!providersOf(d).canEncrypt()) return { ok: false, code: "encryption-unavailable" };
      if (!(await providersOf(d).hasKey(writer))) return { ok: false, code: "no-key" };
      d.resumeOnlineSpeech();
    }
    await d.patchSettings({ speechWriter: writer });
    return { ok: true };
  },
  rewriteTry: (id, key) => providersOf(d).tryIt(id, key),
  rewriteSetWriter: async (writer) => {
    if (writer !== "local") {
      if (!providersOf(d).canEncrypt()) return { ok: false, code: "encryption-unavailable" };
      if (!(await providersOf(d).hasKey(writer))) return { ok: false, code: "no-key" };
    }
    await d.patchSettings({ rewriteWriter: writer });
    return { ok: true };
  },
});

/** The Settings pages call these (only the app window may); the HUD page may only press its own buttons. Arguments are checked before any handler runs. */
export function registerDictationIpc(d: DictationService, isAppWindow: (contents: Electron.WebContents) => boolean): void {
  const handlers = handlersOf(d);
  registerValidatedIpc<DictationMethod>(ipcMain, {
    methods: DICTATION_METHODS,
    channel: dictationChannel,
    args: DICTATION_ARGS,
    handler: (m) => handlers[m] as (...a: unknown[]) => unknown,
    trusted: (e) => isAppWindow(e.sender),
  });
  ipcMain.on(HUD_ACTION, (e, action) => {
    const parsed = v.safeParse(HudActionSchema, action);
    if (parsed.success && d.hudOf(e.sender)) d.actions.hudAction(parsed.output);
  });
  ipcMain.on(HUD_POINTER, (e, over) => {
    const w = d.hudOf(e.sender);
    w?.pointerOver?.(over === true);
    if (w) d.presenter.hover(over === true);
  });
}
