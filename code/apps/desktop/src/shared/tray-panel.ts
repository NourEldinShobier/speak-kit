import { hotkeyText } from "./dictation/keys";
import { exportRunning, type ExportView } from "./export";
import type { TrayContext } from "./tray";

/** What the tray panel shows: dictation beats an export, an export beats idle. */
export type TrayPanelView =
  | { mode: "idle"; key?: string }
  | { mode: "dictating"; key: string; app?: string }
  | { mode: "exporting"; name: string; percent: number; sentence?: { n: number; total: number } };

/** What main sends the page: the view, and the interface language chosen in Settings. */
export interface TrayPanelPayload {
  view: TrayPanelView;
  language: string;
}

export const TRAY_PANEL_ACTIONS = ["open", "settings", "cancel-export", "cancel-dictation"] as const;
export type TrayPanelAction = (typeof TRAY_PANEL_ACTIONS)[number];

export const TRAY_PANEL_VIEW = "tray-panel:view";
export const TRAY_PANEL_ACTION = "tray-panel:action";

export const TRAY_PANEL_SIZE_EVENT = "tray-panel:size";

/** The window size before the page reports its card: the card heights measured in a real window, plus the margin its shadow needs, in px. */
export const TRAY_PANEL_SIZE = { width: 356, pad: 8, height: { idle: 186, dictating: 220, exporting: 209 } } as const;

export function trayPanelView(c: TrayContext, exports: ExportView[]): TrayPanelView {
  if (c.dictation?.recording) return { mode: "dictating", key: hotkeyText(c.dictation.hotkey, c.platform), ...(c.dictation.target && { app: c.dictation.target }) };
  const running = exports.find(exportRunning);
  if (running) {
    const sentence = running.stage === "rendering" && running.total > 0 ? { n: Math.min(running.done + 1, running.total), total: running.total } : undefined;
    return { mode: "exporting", name: running.name, percent: Math.round(running.progress * 100), ...(sentence && { sentence }) };
  }
  const key = c.dictation?.enabled ? hotkeyText(c.dictation.hotkey, c.platform) : undefined;
  return { mode: "idle", ...(key && { key }) };
}
