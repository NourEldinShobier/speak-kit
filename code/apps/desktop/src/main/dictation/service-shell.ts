import type { Ctx } from "../context";
import { filePickers } from "./history-api";
import { createPresenter, modelProblem, type HudPresenter } from "./hud-presenter";
import type { InsertResult } from "./os";
import type { DictationService } from "./service";
import type { DictationServiceOptions } from "./service-options";
import { createParts, type Parts, type PartsHost } from "./service-parts";

interface ShellHost extends Pick<PartsHost, "failure" | "hotkeys" | "changed" | "audio" | "cleared"> {
  svc: Pick<DictationService, "stt" | "speech" | "models" | "patchSettings" | "scriptedFiles" | "ready" | "core" | "state" | "os" | "download">;
  ctx: Ctx;
  o: DictationServiceOptions;
  lastInsert(): InsertResult | undefined;
}

/** The HUD presenter, and the parts that act on the dictation through it. */
export function createShell(h: ShellHost): { presenter: HudPresenter; parts: Parts } {
  const { svc, ctx, o } = h;
  const cfg = () => ctx.config.dictation;
  const downloadFromHud = () => {
    ctx.showWindow();
    ctx.sendUi({ type: "nav", page: "dictation" });
    void svc.download(cfg().model);
  };
  const presenter = createPresenter({
    os: () => svc.os,
    cfg,
    failure: h.failure,
    lastInsert: () => h.lastInsert(),
    speechReady: () => svc.stt.status().state === "ready",
    why: () => modelProblem(svc.models.failure),
  });
  svc.stt.onStatus(() => presenter.onSpeechStatus());
  const parts = createParts({
    ready: () => svc.ready,
    failure: h.failure,
    presenter,
    core: () => svc.core,
    hotkeys: h.hotkeys,
    state: () => svc.state,
    changed: h.changed,
    download: downloadFromHud,
    audio: h.audio,
    cfg,
    os: () => svc.os,
    setTerms: (list) => void svc.patchSettings({ terms: list }),
    stt: svc.stt,
    catalog: () => svc.speech.catalog(),
    files: o.files ?? filePickers(o.parent, __TEST_CODE__ && o.test ? svc.scriptedFiles : undefined),
    warn: (title, detail) => ctx.log.warn(title, detail),
    ...(h.cleared && { cleared: h.cleared }),
    key: { test: o.test, hasKey: async () => (await o.providers?.hasKey(cfg().rewriteWriter === "groq" ? "groq" : "openai")) ?? false },
  });
  return { presenter, parts };
}
