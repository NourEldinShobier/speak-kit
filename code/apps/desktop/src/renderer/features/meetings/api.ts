import "../../../shared/i18n/packs/meetings";
import type { MeetingsBridge } from "../../../shared/meetings/contract";

declare global {
  interface Window {
    speakkitMeetings: MeetingsBridge;
  }
}

/** The preload's meetings bridge. Read at call time so tests can put a fake on the window. */
export const meetings = (): MeetingsBridge => window.speakkitMeetings;

/** 12:31, or 3:50:00 from one hour on. */
export function timeLabel(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
