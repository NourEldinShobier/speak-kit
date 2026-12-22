import { contextBridge, ipcRenderer } from "electron";
import { MEETING_FROM_PAGE, MEETING_TO_PAGE, type FromPage, type ToPage } from "../shared/meetings/contract";

/** The hidden meeting recorder page hears open and close and sends what it records; it has no other access. */
contextBridge.exposeInMainWorld("speakkitMeeting", {
  onCommand(cb: (c: ToPage) => void) {
    ipcRenderer.on(MEETING_TO_PAGE, (_, c: ToPage) => cb(c));
  },
  send: (m: FromPage) => ipcRenderer.send(MEETING_FROM_PAGE, m),
});
