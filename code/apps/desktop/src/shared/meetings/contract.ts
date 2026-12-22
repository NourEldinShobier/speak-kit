/** Meeting capture: the types other parts of the app see, and the messages between main and the hidden recorder page. */
export type MeetingTrack = "you" | "others";
export type PerTrack<T> = Record<MeetingTrack, T>;

export const MEETING_RATE = 16_000;

export type MeetingFailure =
  | "low-space" // start refused: under 2 GB free
  | "disk-full" // recording ended: under 500 MB free; what was recorded is kept
  | "disk-write"
  | "mic-denied"
  | "mic-missing"
  | "system-audio"
  | "recorder-window" // the hidden window did not load or answer
  | "capture-lost"; // the recorder page died or stopped sending

export interface Meeting {
  id: string;
  title: string;
  startedAt: number;
  sampleRate: number;
  durationMs: number;
  /** Absolute paths of raw PCM files: 16-bit little-endian, mono, no header. Both have the same length once `done`. */
  files: PerTrack<string>;
  state: "done" | "unfinished";
}

export type MeetingState =
  | { state: "idle"; saved?: { meeting: Meeting; endedBy: "user" | "cap" } }
  | { state: "starting" }
  | {
      state: "recording";
      meetingId: string;
      title: string;
      elapsedMs: number;
      /** RMS of the last block, 0 to 1. */
      levels: PerTrack<number>;
      /** True after 10 s without sound on that track; false again when sound returns. */
      silent: PerTrack<boolean>;
      /** The device went away and is being reopened; silence is written meanwhile. */
      lost: PerTrack<boolean>;
      /** How many times each track was reopened ("Microphone changed"). */
      reopened: PerTrack<number>;
      /** From 3 h 50 min; the recording stops and saves itself at 4 h. */
      capWarning: boolean;
      /** Under 2 GB free. */
      lowSpace: boolean;
    }
  | { state: "stopping"; meetingId: string }
  | { state: "failed"; reason: MeetingFailure; meetingId?: string };

export const MEETING_TO_PAGE = "meeting-recorder:to-page";
export const MEETING_FROM_PAGE = "meeting-recorder:from-page";

export type ToPage = { type: "open" } | { type: "close" };
export type FromPage =
  | { type: "ready" }
  | { type: "opened"; error?: "mic-denied" | "mic-missing" | "system-audio" | "recorder-window" }
  /** `at` is the first sample's position since the page opened; both arrays have the same length. */
  | { type: "block"; at: number; you: Float32Array; others: Float32Array }
  | { type: "track"; track: MeetingTrack; status: "lost" | "reopened" }
  | { type: "closed" };

/** What the app window may ask of meetings (`window.speakkitMeetings`). */
export interface MeetingsBridge {
  state(): Promise<MeetingState>;
  /** Resolves with `recording` or `failed`. */
  start(o: { title: string }): Promise<MeetingState>;
  /** Resolves with `idle` or `failed`, after the meeting is in the transcripts library and its job is queued. */
  stop(): Promise<MeetingState>;
  /** Killed recordings (`unfinished`) and saved ones not yet in the library (`done`). */
  listUnfinished(): Promise<Meeting[]>;
  /** Puts an unfinished meeting into the library. `id` is the transcript's. */
  recover(id: string): Promise<{ ok: true; id: string } | { ok: false }>;
  discard(id: string): Promise<boolean>;
  /** The answer to "keep the audio?" for a transcript id: false deletes both tracks. */
  keepAudio(id: string, keep: boolean): Promise<void>;
  /** About 10 events per second while recording. */
  onState(cb: (s: MeetingState) => void): () => void;
}
