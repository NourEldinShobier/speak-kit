import type { IpcRenderer } from "electron";
import { MEETINGS_EVENT, MEETINGS_METHODS, meetingsChannel } from "../shared/meetings/channels";
import type { MeetingsBridge, MeetingState } from "../shared/meetings/contract";

export function meetingsBridge(ipc: IpcRenderer): MeetingsBridge {
  const bridge = Object.fromEntries(MEETINGS_METHODS.map((m) => [m, (...args: unknown[]) => ipc.invoke(meetingsChannel(m), ...args)])) as unknown as MeetingsBridge;
  bridge.onState = (cb) => {
    const h = (_: unknown, s: MeetingState) => cb(s);
    ipc.on(MEETINGS_EVENT, h);
    return () => void ipc.off(MEETINGS_EVENT, h);
  };
  return bridge;
}
