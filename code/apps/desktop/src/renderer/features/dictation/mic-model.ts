import type { MicStatus } from "@speakkit/dictation";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import type { DictationConfig } from "../../../shared/dictation/settings";

export const OUTPUT_OPTIONS = [
  { id: "restore", label: "dp.outRestore" },
  { id: "keep", label: "dp.outKeep" },
  { id: "copy", label: "dp.outCopy" },
] as const;

export const OUTPUT_HELP = {
  restore: "dp.outRestoreHelp",
  keep: "dp.outKeepHelp",
  copy: "dp.outCopyHelp",
} as const satisfies Record<DictationConfig["output"], string>;

/** The line under the microphone row, and whether it is a problem. `off` is given while dictation is off: how many inputs the system lists, when counted. `link` means the operating system privacy page can be opened. */
export function micLine(mic: MicStatus, canOpenPrivacy: boolean, off?: { inputs?: number | undefined }): { text: string; problem: boolean; link: boolean } {
  // The microphone window exists only while dictation is on. Before that the page can only count the inputs the system lists (names stay hidden): none is a finding, one or more is not a problem.
  if (off) {
    const { inputs } = off;
    if (inputs === 0) return { text: at("au.noMicFound"), problem: true, link: false };
    return { text: at(inputs ? "au.micConnected" : "au.micLater"), problem: false, link: false };
  }
  switch (mic.kind) {
    case "ready":
      return { text: at("au.using", { name: mic.label }), problem: false, link: false };
    case "back":
      return { text: at("au.back", { name: mic.label }), problem: false, link: false };
    case "bluetooth":
      return { text: at("au.headset", { name: mic.label }), problem: false, link: false };
    case "none":
      return { text: at("au.noMicFound"), problem: true, link: false };
    case "built-in-off":
      return { text: at("au.builtInOff"), problem: true, link: false };
    case "busy":
      return { text: at("au.busy"), problem: true, link: false };
    case "blocked":
      return { text: at("au.blocked"), problem: true, link: mic.privacyLink && canOpenPrivacy };
    case "reconnecting":
      return { text: at("au.reconnecting"), problem: true, link: false };
    case "lost":
      return { text: at("au.lost"), problem: true, link: false };
  }
}
