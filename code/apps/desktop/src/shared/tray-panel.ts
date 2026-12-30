import { hotkeyText } from "./dictation/keys";
import { exportRunning, type ExportView } from "./export";
import type { TrayContext } from "./tray";

/** The rows under the status: each is present only when there is something to show. */
export interface TrayPanelRows {
  /** The dictation switch; absent where dictation is not supported. */
  dictation?: { on: boolean; key: string; failed?: boolean };
  /** A meeting being recorded now. */
  meeting?: { id: string; title: string; seconds: number };
  /** The reading in progress. */
  reading?: { paused: boolean; n: number; total: number; title: string };
  last?: { text: string; app?: string; at: number };
}

/** What main knows beyond the tray menu's context. */
export type TrayPanelLive = Pick<TrayPanelRows, "meeting" | "last"> & { hotkeyFailed?: boolean };

/** What the tray panel shows: dictation beats an export, an export beats idle. */
export type TrayPanelView = TrayPanelRows &
  ({ mode: "idle"; key?: string } | { mode: "dictating"; key: string; app?: string } | { mode: "exporting"; name: string; percent: number; sentence?: { n: number; total: number } });

/** What main sends the page: the view, and the interface language chosen in Settings. */
export interface TrayPanelPayload {
  view: TrayPanelView;
  language: string;
}

export const TRAY_PANEL_ACTIONS = [
  "open",
  "settings",
  "cancel-export",
  "cancel-dictation",
  "dictation",
  "restart-dictation",
  "record-meeting",
  "open-meeting",
  "stop-meeting",
  "copy-last",
  "pause",
  "resume",
  "stop",
  "quit",
] as const;
export type TrayPanelAction = (typeof TRAY_PANEL_ACTIONS)[number];

/** Actions done in place: the panel stays open and shows the result. */
export const TRAY_PANEL_STAYS: readonly TrayPanelAction[] = ["dictation", "restart-dictation", "stop-meeting", "copy-last", "pause", "resume", "stop"];

export const TRAY_PANEL_VIEW = "tray-panel:view";
export const TRAY_PANEL_ACTION = "tray-panel:action";

export const TRAY_PANEL_SIZE_EVENT = "tray-panel:size";

/** The window size before the page reports its card: the card heights measured in a real window, plus the margin its shadow needs, in px. */
export const TRAY_PANEL_SIZE = { width: 320, pad: 8, height: { idle: 380, dictating: 480, exporting: 480 } } as const;

function rows(c: TrayContext, { hotkeyFailed, meeting, last }: TrayPanelLive): TrayPanelRows {
  const d = c.dictation;
  const r = c.reader;
  const reading = r.status === "playing" || r.status === "preparing" || r.status === "paused";
  return {
    ...(d && { dictation: { on: d.enabled, key: hotkeyText(d.hotkey, c.platform), ...(d.enabled && hotkeyFailed && { failed: true }) } }),
    ...(meeting && { meeting }),
    ...(reading && { reading: { paused: r.status === "paused", n: r.index + 1, total: r.total, title: r.title } }),
    ...(last && { last }),
  };
}

export function trayPanelView(c: TrayContext, exports: ExportView[], live: TrayPanelLive = {}): TrayPanelView {
  const more = rows(c, live);
  if (c.dictation?.recording) return { ...more, mode: "dictating", key: hotkeyText(c.dictation.hotkey, c.platform), ...(c.dictation.target && { app: c.dictation.target }) };
  const running = exports.find(exportRunning);
  if (running) {
    const sentence = running.stage === "rendering" && running.total > 0 ? { n: Math.min(running.done + 1, running.total), total: running.total } : undefined;
    return { ...more, mode: "exporting", name: running.name, percent: Math.round(running.progress * 100), ...(sentence && { sentence }) };
  }
  const key = c.dictation?.enabled ? hotkeyText(c.dictation.hotkey, c.platform) : undefined;
  return { ...more, mode: "idle", ...(key && { key }) };
}
