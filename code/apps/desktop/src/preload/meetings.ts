import type { IpcRenderer } from "electron";
import { MEETINGS_EVENT, MEETINGS_FLUSH_EVENT, MEETINGS_METHODS, MEETINGS_PREVIEW_EVENT, meetingsChannel } from "../shared/meetings/channels";
import type { MeetingsBridge, MeetingPreview, MeetingState } from "../shared/meetings/contract";

export function meetingsBridge(ipc: IpcRenderer): MeetingsBridge {
  const bridge = Object.fromEntries(MEETINGS_METHODS.map((m) => [m, (...args: unknown[]) => ipc.invoke(meetingsChannel(m), ...args)])) as unknown as MeetingsBridge;
  bridge.onState = (cb) => {
    const h = (_: unknown, s: MeetingState) => cb(s);
    ipc.on(MEETINGS_EVENT, h);
    return () => void ipc.off(MEETINGS_EVENT, h);
  };
  bridge.onPreview = (cb) => {
    const h = (_: unknown, p: MeetingPreview) => cb(p);
    ipc.on(MEETINGS_PREVIEW_EVENT, h);
    return () => void ipc.off(MEETINGS_PREVIEW_EVENT, h);
  };
  bridge.onFlush = (cb) => {
    const h = () => cb();
    ipc.on(MEETINGS_FLUSH_EVENT, h);
    return () => void ipc.off(MEETINGS_FLUSH_EVENT, h);
  };
  return bridge;
}
