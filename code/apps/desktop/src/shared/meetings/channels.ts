/** Plain constants shared with the sandboxed preload, which cannot load packages: keep valibot and Electron out of this file. */
export const MEETINGS_METHODS = ["state", "start", "stop", "listUnfinished", "recover", "discard", "keepAudio"] as const;
export type MeetingsMethod = (typeof MEETINGS_METHODS)[number];
export const meetingsChannel = (m: string) => `speakkit:meetings:${m}`;
/** Main to the app window: the new `MeetingState`. */
export const MEETINGS_EVENT = "speakkit:meetings:state";
