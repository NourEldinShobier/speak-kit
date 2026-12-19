import type { MicStatus } from "@speakkit/dictation";
import type { DictationConfig } from "../../../shared/dictation/settings";

export const OUTPUT_OPTIONS = [
  { id: "restore", label: "Paste and restore" },
  { id: "keep", label: "Paste and keep" },
  { id: "copy", label: "Copy only" },
] as const;

export const OUTPUT_HELP: Record<DictationConfig["output"], string> = {
  restore: "Pastes the text, then puts back what was on your clipboard.",
  keep: "Pastes the text and leaves it on your clipboard.",
  copy: "Only copies the text. Nothing is typed into the app.",
};

/** The line under the microphone row, and whether it is a problem. `off` is given while dictation is off: how many inputs the system lists, when counted. `link` means the operating system privacy page can be opened. */
export function micLine(mic: MicStatus, canOpenPrivacy: boolean, off?: { inputs?: number | undefined }): { text: string; problem: boolean; link: boolean } {
  // The microphone window exists only while dictation is on. Before that the page can only count the inputs the system lists (names stay hidden): none is a finding, one or more is not a problem.
  if (off) {
    const { inputs } = off;
    if (inputs === 0) return { text: "No microphone found", problem: true, link: false };
    return { text: inputs ? "A microphone is connected. Its name shows when dictation is on." : "The microphone is checked when dictation is on", problem: false, link: false };
  }
  switch (mic.kind) {
    case "ready":
      return { text: `Using ${mic.label}`, problem: false, link: false };
    case "back":
      return { text: `${mic.label} is back`, problem: false, link: false };
    case "bluetooth":
      return { text: `${mic.label} is a headset. Its microphone lowers the sound quality of calls while it records.`, problem: false, link: false };
    case "none":
      return { text: "No microphone found", problem: true, link: false };
    case "built-in-off":
      return { text: "The built-in microphone is off, for example with the lid closed. Connect or pick another microphone.", problem: true, link: false };
    case "busy":
      return { text: "Another app is using the microphone", problem: true, link: false };
    case "blocked":
      return { text: "The microphone is muted or blocked", problem: true, link: mic.privacyLink && canOpenPrivacy };
    case "reconnecting":
      return { text: "Reconnecting the microphone", problem: true, link: false };
    case "lost":
      return { text: "The microphone was lost and could not be reopened. Plug it in again.", problem: true, link: false };
  }
}
