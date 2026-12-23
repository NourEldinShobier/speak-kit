import type { Health } from "@speakkit/protocol";
import { clock } from "@speakkit/transcripts/pure";
import { at } from "./i18n";
import "./i18n/packs/main";
import { trayState as engineTrayState, trayTooltip, type TrayState } from "./engine-view";
import type { DesktopError } from "./errors";
import type { ReaderState } from "./reader";
import { hotkeyText } from "./dictation/keys";
import type { Bindings } from "./shortcuts";
import type { UpdateState } from "./updates";

/** Everything the tray icon, tooltip and menu depend on. */
export interface TrayContext {
  health: Health | null;
  serverError: DesktopError | null;
  reader: ReaderState;
  update: UpdateState;
  exportsRunning: number;
  /** A meeting is being recorded. */
  meeting?: boolean;
  /** How long it has been recording. */
  meetingSeconds?: number;
  shortcuts: Bindings;
  /** `process.platform`, for how keys are named in menu text. */
  platform?: string;
  /** One line about a problem that happened while the window was closed; the first row of the menu. */
  notice?: string;
  /** The system theme of the taskbar or menu bar is dark. */
  darkTaskbar?: boolean;
  /** Absent where dictation cannot run (no key hook on this platform yet). */
  dictation?: {
    enabled: boolean;
    hotkey: string;
    /** Pause all shortcuts is on. */ paused?: boolean;
    /** Key chord of Paste last, shown beside the row. */ pasteLast?: string;
    /** The last dictations, newest first. */ recent?: string[];
    /** A dictation is being recorded now. */ recording?: boolean;
    /** Readable name of the program the text will go into, while recording. */ target?: string;
  };
}

/** Icon variant: a meeting being recorded beats everything, error beats paused beats "needs you" (update ready) beats working (download, load, reading, export) beats the engine's own state. */
export function trayIconState(c: TrayContext): TrayState {
  if (c.meeting) return "recording";
  const engine = engineTrayState(c.health, c.serverError);
  if (engine === "error") return "error";
  if (c.reader.status === "paused" || c.dictation?.paused) return "paused";
  if (c.update.kind === "ready") return "attention";
  if (c.reader.status === "playing" || c.reader.status === "preparing" || c.exportsRunning > 0) return "working";
  return engine;
}

/** Windows draws a separate icon for a dark taskbar; the macOS menu bar tints a template image itself, so it has one variant. */
export const trayIconVariant = (c: TrayContext): "light" | "dark" => (c.platform === "win32" && c.darkTaskbar ? "dark" : "light");

export function trayTooltipFor(c: TrayContext): string {
  const r = c.reader;
  if (c.meeting) return at("tray.tipMeeting", { time: clock(c.meetingSeconds ?? 0) });
  if (c.dictation?.recording) return at("tray.tipDictating");
  if (c.dictation?.paused) return at("tray.tipPaused");
  if (r.status === "playing" || r.status === "preparing") return at("tray.tipReading", { n: r.index + 1, total: r.total, title: r.title });
  if (r.status === "paused") return at("tray.tipReadingPaused", { title: r.title });
  if (c.exportsRunning) return at("tray.tipExporting", { n: c.exportsRunning });
  if (c.update.kind === "ready") return at("tray.tipUpdate", { version: c.update.version });
  return trayTooltip(c.health, c.serverError);
}

export type TrayAction =
  | "dictation"
  | "dictation-history"
  | "paste-last"
  | "pause-shortcuts"
  | "dictation-settings"
  | "dictation-copy-0"
  | "dictation-copy-1"
  | "dictation-copy-2"
  | "dictation-copy-3"
  | "dictation-copy-4"
  | "open"
  | "pause"
  | "resume"
  | "stop"
  | "cancel-export"
  | "stop-meeting"
  | "wake"
  | "restart-engine"
  | "settings"
  | "check-updates"
  | "restart-update"
  | "quit";

export type TrayItem =
  | { type: "separator" }
  | { type: "submenu"; label: string; items: TrayItem[] }
  | { type: "item"; action: TrayAction; label: string; enabled: boolean; checked?: boolean; hint?: string };

export const RECENT_ROWS = 5;
const RECENT_CHARS = 48;

/** One line of a dictation for a menu row: whitespace folded, cut with an ellipsis. */
export const recentLabel = (text: string): string => {
  const one = text.replaceAll(/\s+/g, " ").trim();
  return one.length > RECENT_CHARS ? `${one.slice(0, RECENT_CHARS - 1)}…` : one;
};

type ItemFn = (action: TrayAction, label: string, extra?: Partial<Extract<TrayItem, { type: "item" }>>) => TrayItem;

/** The dictation rows; none where dictation is not supported. */
function dictationRows(c: TrayContext, item: ItemFn): TrayItem[] {
  if (!c.dictation) return [];
  const d = c.dictation;
  const rows: TrayItem[] = [];
  rows.push(item("dictation", at("tray.dictation"), { checked: d.enabled }));
  // A caption, not a command: disabled and without an action of its own.
  if (d.enabled) rows.push(item("dictation-settings", at("tray.hold", { key: hotkeyText(d.hotkey, c.platform) }), { enabled: false }));
  rows.push(item("paste-last", at("tray.pasteLast"), {}));
  if (d.recent?.length) rows.push({ type: "submenu", label: at("tray.copyRecent"), items: d.recent.slice(0, RECENT_ROWS).map((t, i) => item(`dictation-copy-${i}` as TrayAction, recentLabel(t))) });
  rows.push(item("dictation-history", at("tray.history")), item("dictation-settings", at("tray.dictationSettings")));
  return rows;
}

/** The short native menu (right click). One row changes with the engine and update state; reading rows appear while reading. */
export function trayMenuModel(c: TrayContext): TrayItem[] {
  const item = (action: TrayAction, label: string, extra: Partial<Extract<TrayItem, { type: "item" }>> = {}): TrayItem => ({ type: "item", action, label, enabled: true, ...extra });
  const sep: TrayItem = { type: "separator" };
  const reading = c.reader.status === "playing" || c.reader.status === "preparing";
  const paused = c.reader.status === "paused";
  const rows: TrayItem[] = c.notice ? [item("open", c.notice), sep, item("open", at("tray.open"))] : [item("open", at("tray.open"))];
  if (c.meeting) rows.push(item("stop-meeting", at("tray.stopMeeting")));
  rows.push(...dictationRows(c, item));
  if (reading) rows.push(item("pause", at("tray.pause"), { hint: c.shortcuts["play-pause"] }), item("stop", at("tray.stop")));
  else if (paused) rows.push(item("resume", at("tray.resume"), { hint: c.shortcuts["play-pause"] }), item("stop", at("tray.stop")));
  if (c.exportsRunning > 0) rows.push(item("cancel-export", at("tray.cancelExport")));
  rows.push(sep, item("settings", at("tray.settings")));
  if (c.update.kind === "ready") rows.push(item("restart-update", at("tray.restartUpdate")));
  else rows.push(item("check-updates", at(c.update.kind === "checking" ? "tray.checking" : "tray.check"), { enabled: c.update.kind !== "checking" && c.update.kind !== "unsupported" }));
  rows.push(sep, item("quit", at("tray.quit")));
  return rows;
}
