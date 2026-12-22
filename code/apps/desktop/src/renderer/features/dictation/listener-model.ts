import type { DictationStatus } from "../../../shared/dictation/contract";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";

export interface Listener {
  label: string;
  /** One plain sentence on why. */
  detail: string;
  /** "ok" is the only state in which pressing the shortcut dictates. */
  tone: "ok" | "off" | "problem";
}

type Input = Pick<DictationStatus, "supported" | "enabled" | "hotkeyReady" | "mic" | "platform"> & { hotkeyFailed?: boolean | undefined };

/** What the shortcut is doing right now, kept apart from the last failure: the listener can be running while the last dictation failed. */
export function listenerStatus(s: Input): Listener {
  if (!s.supported) return { label: at("ls.na"), detail: at("ls.naSub"), tone: "off" };
  if (!s.enabled) return { label: at("ls.stopped"), detail: at("ls.offSub"), tone: "off" };
  if (s.hotkeyFailed) {
    return s.platform === "darwin" ? { label: at("ls.permission"), detail: at("ls.macSub"), tone: "problem" } : { label: at("ls.stopped"), detail: at("ls.failedSub"), tone: "problem" };
  }
  switch (s.mic.kind) {
    case "blocked":
      return { label: at("ls.permission"), detail: at("ls.blockedSub"), tone: "problem" };
    case "none":
    case "built-in-off":
    case "lost":
      return { label: at("ls.noMic"), detail: at("ls.noMicSub"), tone: "problem" };
    case "reconnecting":
      return { label: at("ls.starting"), detail: at("ls.reconnectSub"), tone: "off" };
    default:
      return s.hotkeyReady ? { label: at("ls.running"), detail: at("ls.runningSub"), tone: "ok" } : { label: at("ls.starting"), detail: at("ls.startingSub"), tone: "off" };
  }
}

/** "10:32" for a failure from today, else the date too. */
export function failureTime(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}
