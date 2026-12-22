import { app, ipcMain, type BrowserWindow } from "electron";
import path from "node:path";
import { MEETINGS_ARGS } from "../../shared/meetings/args";
import { MEETINGS_EVENT, MEETINGS_METHODS, meetingsChannel, type MeetingsMethod } from "../../shared/meetings/channels";
import { registerValidatedIpc } from "../ipc-register";
import { createMeetingCapture, type MeetingPorts } from "./capture";
import { createFakeSource } from "./fake-source";
import { createMeetingService, type MeetingService, type MeetingServiceOptions } from "./service";
import { createWindowSource } from "./window-source";

export interface MeetingsOptions extends Omit<MeetingServiceOptions, "capture"> {
  ports: MeetingPorts;
  /** The URL of the recorder page. */
  page: string;
  parent(): BrowserWindow | null;
  /** End-to-end runs: made-up sound instead of the recorder window. */
  fake?: boolean;
}

/** Meetings in the desktop app: the capture, the library hand-over and the IPC of the app window. */
export function setupMeetings({ ports, page, parent, fake, ...o }: MeetingsOptions): MeetingService {
  const capture = createMeetingCapture({
    dir: path.join(app.getPath("userData"), "meetings"),
    ports,
    source: () => (__TEST_CODE__ && fake ? createFakeSource() : createWindowSource({ page })),
  });
  const service = createMeetingService({
    ...o,
    capture,
    onState: (s, active) => {
      o.onState(s, active);
      const c = parent()?.webContents;
      if (c && !c.isDestroyed()) c.send(MEETINGS_EVENT, s);
    },
  });
  registerValidatedIpc<MeetingsMethod>(ipcMain, {
    methods: MEETINGS_METHODS,
    channel: meetingsChannel,
    args: MEETINGS_ARGS,
    handler: (m) =>
      (m === "state" ? async () => service.state() : service[m]) as (...a: unknown[]) => unknown,
    trusted: (e) => parent()?.webContents === e.sender,
  });
  void service.init().catch((e: unknown) => o.warn("meetings did not start", e instanceof Error ? e.message : String(e)));
  return service;
}
