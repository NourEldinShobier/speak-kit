import { contextBridge, ipcRenderer } from "electron";
import { TRAY_PANEL_ACTION, TRAY_PANEL_SIZE_EVENT, TRAY_PANEL_VIEW, type TrayPanelAction, type TrayPanelPayload } from "../shared/tray-panel";
import { setPlatformEarly } from "./platform-attr";

/** The tray panel page gets its view from main and can ask for four actions and report its card height; it has no other access. */
contextBridge.exposeInMainWorld("speakkitTray", {
  onView(cb: (v: TrayPanelPayload) => void) {
    const h = (_: unknown, v: TrayPanelPayload) => cb(v);
    ipcRenderer.on(TRAY_PANEL_VIEW, h);
    return () => void ipcRenderer.off(TRAY_PANEL_VIEW, h);
  },
  action: (a: TrayPanelAction) => ipcRenderer.send(TRAY_PANEL_ACTION, a),
  size: (height: number) => ipcRenderer.send(TRAY_PANEL_SIZE_EVENT, height),
});

setPlatformEarly(document, process.platform);
