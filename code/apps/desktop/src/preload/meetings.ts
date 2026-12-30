import type { IpcRenderer } from "electron";
import { MEETINGS_EVENT, MEETINGS_FLUSH_EVENT, MEETINGS_METHODS, MEETINGS_PREVIEW_EVENT, meetingsChannel } from "../shared/meetings/channels";
import type { MeetingsBridge, MeetingPreview, MeetingState } from "../shared/meetings/contract";

/** One function per [method, channel] pair, each handing its arguments to the main process. */
export function invokers<T>(ipc: IpcRenderer, pairs: readonly (readonly [string, string])[]): T {
  return Object.fromEntries(pairs.map(([m, ch]) => [m, (...args: unknown[]) => ipc.invoke(ch, ...args)])) as unknown as T;
}

export function meetingsBridge(ipc: IpcRenderer): MeetingsBridge {
  const bridge = invokers<MeetingsBridge>(
    ipc,
    MEETINGS_METHODS.map((m) => [m, meetingsChannel(m)]),
  );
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
