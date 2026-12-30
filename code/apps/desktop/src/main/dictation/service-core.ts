import { ipcMain } from "electron";
import { createDictation, type AudioStore, type Dictation, type Rewriter } from "@speakkit/dictation";
import { MIC_LEVEL_EVENT } from "../../shared/dictation/channels";
import type { RecorderEvent } from "../../shared/dictation/contract";
import type { Ctx } from "../context";
import type { DictationService, DictationServiceOptions } from "./service";
import type { SwitchableHotkeys } from "./hotkey-source";
import type { DictationOs, InsertResult } from "./os";
import path from "node:path";
import { createFixtureRecorder } from "./fixture-recorder";
import { createInserterPort, ReplayRecorder } from "./ports";
import { createRecorderHost, type RecorderHost } from "./recorder";
import { createSpool, type Spool } from "./spool";
import { createSpooledRecorder, type SpooledRecorder } from "./spooled-recorder";
import { RECORDER_RATE } from "../../shared/dictation/contract";
import { openRecorderWindow, recorderHandle } from "./recorder-window";
import { clock, coreSettings, keepOpenMs } from "./service-support";
import { chooseRewriter, createLocalRewriter } from "./local-rewriter";
import { historyFiles, scriptedRewriter, trashViaShell } from "./service-wiring";
import type { Failure } from "./service-parts";
import { createTranscriber } from "./stt";
import { createOnlineTranscriber } from "./online-transcriber";
import { supportsLanguage } from "./models";

/** What the dictation core and its microphone window are wired to; the service lends these. */
export interface CoreHost {
  ctx: Ctx;
  o: Pick<DictationServiceOptions, "dataDir" | "micOwner" | "pageSite" | "parent" | "test" | "trash" | "rewriter" | "providers" | "onRewriteFailure" | "onSpeechFailure">;
  /** The words were not sent because the model cannot read a prompt. */
  onPromptDropped(): void;
  /** The service's public parts: the speech engine, the models, the HUD, the microphone state, and the test switch that refuses the microphone. */
  svc: Pick<DictationService, "stt" | "speech" | "models" | "writer" | "presenter" | "mic" | "micDenied" | "fakeRewrite">;
  failure: Failure;
  os: DictationOs;
  hotkeys: SwitchableHotkeys;
  /** The renderer page file of this name, as a URL. */
  page(name: string): string;
  onMicEvent(e: RecorderEvent): void;
  inserted(r: InsertResult): void;
}

const NO_PROVIDERS: Rewriter = { rewrite: () => Promise.reject(new Error("no online writer")) };

/** The writer the settings name, read at every dictation: an online service with its saved key, or the model on this computer. */
const realRewriter = ({ ctx, o, svc }: CoreHost) =>
  chooseRewriter(() => ctx.config.dictation.rewriteWriter, {
    openai: o.providers?.rewriter("openai", (r, again) => o.onRewriteFailure?.("openai", r, again)) ?? NO_PROVIDERS,
    groq: o.providers?.rewriter("groq", (r, again) => o.onRewriteFailure?.("groq", r, again)) ?? NO_PROVIDERS,
    local: createLocalRewriter(svc.writer.port),
  });

/** The microphone window, and the spool that keeps each of its takes on disk. */
function createMicParts(h: CoreHost) {
  const { ctx, o, svc } = h;
  const cfg = () => ctx.config.dictation;
  let spooled: SpooledRecorder | undefined;
  const recorder = createRecorderHost({
    ipcMain,
    onChunk: (pcm) => spooled?.chunk(pcm),
    onLevel: (n) => {
      svc.presenter.setLevel(n);
      if (svc.mic.meter) o.parent()?.webContents.send(MIC_LEVEL_EVENT, n);
    },
    mic: () => ({ saved: cfg().microphone, avoidBluetooth: cfg().avoidBluetooth, keepMs: keepOpenMs(cfg()) }),
    onEvent: h.onMicEvent,
    open: () => recorderHandle(openRecorderWindow({ page: h.page("recorder.html"), micAllowed: () => !svc.micDenied })),
  });
  const spool = createSpool({ dir: path.join(o.dataDir, "dictation-spool") });
  const kept = (spooled = createSpooledRecorder(recorder, spool, { rate: RECORDER_RATE, enabled: () => cfg().retention !== "off" }));
  return { recorder, spool, kept };
}

/** The speech model on this computer, and the online writer over it when there are online services. */
function createTranscribers(h: CoreHost) {
  const { ctx, o, svc } = h;
  const cfg = () => ctx.config.dictation;
  const local = createTranscriber({
    stt: svc.stt,
    model: () => cfg().model,
    models: () => svc.speech.catalog(),
    onUsed: (id) => svc.speech.used(id),
    onFailedClip: (c) => (h.failure.clip = c),
    onModelError: (d) => svc.models.report(d),
    onPromptDropped: h.onPromptDropped,
    log: (stage, why) => ctx.log.warn(`dictation stage ${stage}`, why),
  });
  const { providers } = o;
  const speech =
    providers &&
    createOnlineTranscriber({
      local,
      choice: () => (providers.canEncrypt() ? cfg().speechWriter : "local"),
      target: (id) => providers.speechTarget(id),
      failed: (id, reason) => {
        ctx.log.warn("dictation stage online-speech", reason);
        o.onSpeechFailure?.(id, reason);
      },
    });
  return { local, speech };
}

/** The microphone window and the dictation core over it, with the speech engine, the inserter and the history file. */
export function buildCore(h: CoreHost): { recorder: RecorderHost; core: Dictation; audio: AudioStore; spool: Spool; spooled: SpooledRecorder; resumeSpeech(): void } {
  const { ctx, o, svc } = h;
  const cfg = () => ctx.config.dictation;
  const { recorder, spool, kept } = createMicParts(h);
  // Test builds only: SPEAKKIT_AUDIO_FIXTURE names a WAV file that stands in for the microphone.
  const fixture = __TEST_CODE__ ? process.env["SPEAKKIT_AUDIO_FIXTURE"] : undefined;
  h.failure.replay = new ReplayRecorder(fixture ? createFixtureRecorder(kept, fixture) : kept);
  let core: Dictation | undefined;
  const files = historyFiles(o.dataDir, o.trash ?? trashViaShell, { onEvicted: (gone) => void core?.history.dropAudio(gone), limitBytes: () => cfg().audioCapMb * 1024 * 1024 });
  const { local, speech } = createTranscribers(h);
  core = createDictation({
    clock,
    recorder: h.failure.replay,
    transcriber: speech ?? local,
    keepClip: (clip) => (h.failure.clip = clip),
    settled: (clip, done) => kept.settled(clip, done),
    held: (clip, cancelled) => kept.held(clip, cancelled),
    // Only the stage name and a reason: spoken text never reaches a log.
    log: (stage, why) => ctx.log.warn(`dictation stage ${stage}`, why),
    inserter: createInserterPort(h.os, h.inserted, { pageSite: o.pageSite, wantsLayout: () => cfg().language === "keyboard" }),
    hotkeys: h.hotkeys,
    storage: files.storage,
    audio: files.audio,
    rewriter: o.rewriter ?? (__TEST_CODE__ && o.test ? scriptedRewriter(() => svc.fakeRewrite) : realRewriter(h)),
    settings: coreSettings(cfg()),
    ...(o.micOwner && { micOwner: o.micOwner }),
    refuse: (key) => {
      const { secondLanguageHotkey, secondLanguage, model } = cfg();
      if (!secondLanguage || key !== secondLanguageHotkey || supportsLanguage(model, secondLanguage, svc.speech.catalog())) return false;
      svc.presenter.secondUnsupported(secondLanguage);
      return true;
    },
  });
  return { recorder, core, audio: files.audio, spool, spooled: kept, resumeSpeech: () => speech?.resume() };
}
