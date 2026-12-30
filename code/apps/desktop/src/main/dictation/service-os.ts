import { powerMonitor, systemPreferences, type BrowserWindow, type WebContents } from "electron";
import path from "node:path";
import { STATUS_EVENT } from "../../shared/dictation/channels";
import type { DictationConfig } from "../../shared/dictation/settings";
import { SPEECH_MODELS_EVENT } from "../../shared/speech-models/channels";
import { rendererUrl } from "../renderer-page";
import { stallMessage } from "./keyboard-hook";
import { MicState } from "./mic-state";
import { createDictationOs, type DictationOs, type HudWindow } from "./os";
import { pauseMicWhileAsleep, resyncOnPower } from "./power-resync";
import type { RecorderHost } from "./recorder";
import type { DictationService } from "./service";
import { clock, windowShown } from "./service-support";

/** The renderer page file of this name, as a URL. */
export const pageOf = (distDir: string) => (name: string) => rendererUrl(name, path.join(distDir, "../renderer"));

export function createMic(h: { recorder(): RecorderHost | undefined; enabled(): boolean; setup(): boolean; parent(): BrowserWindow | null }): MicState {
  return new MicState(process.platform === "win32", () => h.recorder(), {
    enabled: () => h.enabled(),
    setup: () => h.setup(),
    windowShown: () => windowShown(h.parent()),
    micGranted: () => process.platform !== "darwin" || systemPreferences.getMediaAccessStatus("microphone") === "granted",
    after: clock.after,
  });
}

export function createServiceOs(h: {
  page(name: string): string;
  cfg(): DictationConfig;
  onHudWindow(w: HudWindow): void;
  onTyping(on: boolean): void;
  warn(title: string, detail: string): void;
}): Promise<DictationOs> {
  return createDictationOs({
    hud: { page: h.page("hud.html"), width: 640, height: 80, bridge: true, place: () => (h.cfg().indicator === "top" ? "top" : "bottom") },
    onHudWindow: (w) => h.onHudWindow(w),
    onTyping: (on) => h.onTyping(on),
    onStall: (gapMs, stall) => h.warn("hotkey stall", stallMessage(gapMs, stall)),
  });
}

/** Lock, sleep and wake: keys are read again, and the microphone is let go while asleep. Returns the two stop functions. */
export function watchPower(h: { resync(): void; recorder(): RecorderHost | undefined; mic: MicState }): [() => void, () => void] {
  return [resyncOnPower(powerMonitor, () => h.resync()), pauseMicWhileAsleep(powerMonitor, { release: () => void h.recorder()?.release(), reopen: () => void h.mic.refresh() })];
}

/** The status and the speech models, to the app window when there is one. */
export function sendStatus(contents: WebContents | undefined, svc: Pick<DictationService, "status" | "speech">): void {
  if (!contents || contents.isDestroyed()) return;
  contents.send(STATUS_EVENT, svc.status());
  contents.send(SPEECH_MODELS_EVENT, svc.speech.view());
}
