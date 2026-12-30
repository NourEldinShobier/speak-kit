import type { BrowserWindow } from "electron";
import { Transfers, WhisperStt } from "@speakkit/engine";
import type { DictationConfig, DictationModelId } from "../../shared/dictation/settings";
import type { Ctx } from "../context";
import type { Settings } from "@speakkit/dictation";
import type { ModelManager, coreSettings, isRecording } from "../dictation";
import type { Stt } from "../dictation";
import { modelFetch } from "./download-fetch";
import { parseHardware } from "./hardware-probe";
import { memoryOf, openFolder, openProxySettings, pickModelFile, probeThisComputer, scanDirs } from "./ports";
import { SpeechModels, type SttExtras } from "./service";
import { createWriterParts, type WriterParts } from "./writer-wiring";

interface Args {
  /** Lent by the dictation service, which builds these parts: importing them here would make an import cycle. */
  lib: { ModelManager: typeof ModelManager; coreSettings: typeof coreSettings; isRecording: typeof isRecording };
  ctx: Ctx;
  o: { modelsDir: string; sttWorker: URL; writerWorker: URL; test: boolean; parent(): BrowserWindow | null };
  /** An engine given by a test or the scripted one; the real engine is made when absent. */
  stt: Stt | undefined;
  select(id: DictationModelId): void;
  push(soon?: boolean): void;
  /** The dictation service: whether it is supported and recording, and the core that must hear about a changed model or language. */
  svc: { readonly supported: boolean; readonly state: { status: string }; readonly core: { configure(s: Partial<Settings>): void } | undefined };
}

/** A test run keeps the plain fetch for local servers, except when it asks for the real engine, whose downloads must take the app path. */
const downloadFetch = (a: Args) => modelFetch(__TEST_CODE__ && a.o.test && !process.env.SPEAKKIT_REAL_STT);

/** The real engine (unless a test gave one): it asks the speech models service where to run, and downloads through the browser engine's fetch. */
function createEngine(a: Args, speech: () => SpeechModels): Stt & SttExtras {
  if (a.stt) return a.stt;
  const systemFetch = downloadFetch(a);
  return new WhisperStt({
    modelsDir: a.o.modelsDir,
    workerUrl: a.o.sttWorker,
    gpu: () => speech().gpuWanted(),
    beforeLoad: () => speech().hardwareKnown(),
    extraModels: () =>
      speech()
        .catalog()
        .filter((m) => m.origin === "custom"),
    onGpuFallback: (m) => speech().onGpuFallback(m),
    timeIntegrated: () => speech().timeIntegrated(),
    onTimed: (w) => speech().onTimed(w),
    ...(systemFetch && { fetch: systemFetch }),
  });
}

/** The rewrite pass's writer: it runs where the speech models run, is released after the same quiet spell, and downloads through the same transfers. */
const createWriter = (a: Args, speech: () => SpeechModels, transfers: Transfers): WriterParts =>
  createWriterParts({
    modelsDir: a.o.modelsDir,
    writerWorker: a.o.writerWorker,
    gpu: () => speech().gpuWanted(),
    idleMinutes: () => a.ctx.config.engines.idleMinutes,
    recording: () => a.lib.isRecording(a.svc.state),
    fetch: downloadFetch(a),
    transfers,
    scanDirs,
    changed: () => a.push(true),
  });

/** Gives the repair button of the failure dialog its actions. */
function wireRepair(modelsDir: string, { stt, models, speech, transfers }: { stt: Stt; models: ModelManager; speech: SpeechModels; transfers: Transfers }): void {
  setRepairer(
    createRepair({
      catalog: () => speech.catalog().map((m) => ({ id: m.id, name: m.name, bytes: m.bytes, sha256: m.sha256 })),
      modelsDir,
      remove: (id) => speech.remove(id),
      download: (id) => speech.download(id),
      installed: (id) => stt.downloaded(id as never),
      failure: (id) => (models.failure?.id === id ? models.failure.error : undefined),
      transfers,
      cancel: (id) => transfers.cancel(id),
    }),
  );
}

/** The speech engine, the model manager and the speech models service, wired to each other and to the app's config. */
import { createRepair, dialogForFailure, emitSystemDialog, setRepairer } from "../system-dialogs";

export function createSpeechParts(a: Args): { stt: Stt; models: ModelManager; speech: SpeechModels; writer: WriterParts } {
  const cfg = (): DictationConfig => a.ctx.config.dictation;
  let speech!: SpeechModels;
  const stt = createEngine(a, () => speech);
  const transfers = new Transfers();
  const writer = createWriter(a, () => speech, transfers);
  const models = new a.lib.ModelManager({
    stt,
    selected: () => cfg().model,
    select: a.select,
    changed: a.push,
    models: () => speech.catalog(),
    transfers,
    blocked: () => speech.floorMessage(),
    switching: () => !!speech.switcher.switching,
    failed: (id, e) => {
      const m = speech.catalog().find((x) => x.id === id);
      if (m) void dialogForFailure(e, m, { modelsDir: a.o.modelsDir }).then((ev) => ev && emitSystemDialog(ev));
    },
  });
  speech = new SpeechModels({
    modelsDir: a.o.modelsDir,
    stt,
    models,
    writer: writer.files,
    config: () => ({ dictation: cfg(), engines: a.ctx.config.engines }),
    save: () => a.ctx.saveConfig(),
    choose: (id, language) => {
      cfg().model = id;
      cfg().language = language as DictationConfig["language"];
      a.ctx.saveConfig();
      a.svc.core?.configure(a.lib.coreSettings(cfg()));
    },
    recording: () => a.lib.isRecording(a.svc.state),
    dictationSupported: () => a.svc.supported,
    hardware: async () => (a.o.test && process.env.SPEAKKIT_HARDWARE && parseHardware(process.env.SPEAKKIT_HARDWARE)) || probeThisComputer(),
    pickFile: (title) => pickModelFile(a.o.parent(), title),
    openFolder,
    openProxySettings,
    memoryOf,
    scanDirs,
    changed: () => a.push(true),
    platform: process.platform,
  });
  stt.onStatus((s) => s.state === "ready" && speech.used());
  wireRepair(a.o.modelsDir, { stt, models, speech, transfers });
  return { stt, models, speech, writer };
}

/**
 * Starts the speech models service (hardware probe, models on disk) and, while dictation is on, feeds the program in front and its keyboard layout to the automatic switching rules; the rules wait 300 ms for them to settle.
 * The layout is also read while the dictation language follows the keyboard, so the reading is fresh at the next key press. Returns the stop function.
 */
export function startSpeech(
  speech: SpeechModels,
  os: { foreground(want?: { layout: boolean }): { exe: string | null; layout?: string | undefined } | null },
  when: { dictationOn: () => boolean; followsKeyboard: () => boolean },
): () => void {
  void speech.init();
  let last = "";
  const t = setInterval(() => {
    if (!when.dictationOn()) return;
    const info = os.foreground({ layout: speech.wantsLayout() || when.followsKeyboard() });
    const c = { app: info?.exe ?? undefined, layout: info?.layout };
    const key = `${c.app}|${c.layout}`;
    if (key === last) return;
    last = key;
    speech.auto.update(c);
  }, 400);
  t.unref();
  return () => clearInterval(t);
}
