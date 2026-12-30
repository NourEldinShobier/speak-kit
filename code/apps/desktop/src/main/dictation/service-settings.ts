import type { DictationConfig, DictationModelId, DictationPatch } from "../../shared/dictation/settings";
import type { SwitchableHotkeys } from "./hotkey-source";
import { supportsLanguage } from "./models";
import type { DictationService } from "./service";
import { syncWriter, warmCaret } from "./service-extras";
import { coreSettings, hotkeyLayout, touchesMicrophone } from "./service-support";

/** A model that lacks the chosen language sets the language back to English. */
export function chooseModel(svc: Pick<DictationService, "speech">, id: DictationModelId, cfg: DictationConfig): void {
  cfg.model = id;
  if (!supportsLanguage(id, cfg.language, svc.speech.catalog())) cfg.language = "en";
}

/** Everything in a patch but the model, which is switched only once it is known to be installed. */
export function saveRest(cfg: DictationConfig, patch: DictationPatch, records: DictationService["records"]): void {
  const { model, ...rest } = patch;
  Object.assign(cfg, rest);
  delete cfg.resetNotice; // any change dismisses the notice about a reset shortcut
  if (model || patch.prompt !== undefined || patch.terms) records.setPromptDropped(false);
}

/** Saves the changed settings and hands them to everything that follows them. */
export function applyPatch(
  h: { svc: Pick<DictationService, "speech" | "core" | "os" | "writer" | "history" | "mic">; cfg: DictationConfig; saveConfig(): void; hotkeys: SwitchableHotkeys | undefined },
  patch: DictationPatch,
): void {
  const { svc, cfg } = h;
  if (!supportsLanguage(cfg.model, cfg.language, svc.speech.catalog())) cfg.language = "en";
  h.saveConfig();
  svc.core?.configure(coreSettings(cfg));
  h.hotkeys?.layout(hotkeyLayout(cfg));
  warmCaret(svc.os, cfg);
  syncWriter(svc.writer.engine, cfg, patch);
  if (patch.retention !== undefined) void svc.history.refresh();
  if (cfg.enabled && touchesMicrophone(patch)) void svc.mic.refresh();
}
