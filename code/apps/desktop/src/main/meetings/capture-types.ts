import { MEETING_RATE, type Erased, type Meeting, type MeetingFailure, type MeetingState, type MeetingTrack, type PerTrack } from "../../shared/meetings/contract";

export interface CaptureHandlers {
  block(at: number, you: Float32Array, others: Float32Array): void;
  track(track: MeetingTrack, status: "lost" | "reopened"): void;
  died(): void;
  /** The system is shutting down: save now. */
  shutdown?(): void;
}

/** Where the samples come from: the hidden recorder window in the app, a fake in tests. One per recording. */
export interface CaptureSource {
  open(h: CaptureHandlers, only?: MeetingTrack): Promise<{ ok: true; devices?: Partial<PerTrack<string>> | undefined } | { ok: false; reason: MeetingFailure }>;
  /** Hands over the remaining samples, then releases everything. Safe after a failed `open`. */
  close(): Promise<void>;
}

/** What a meeting does to the rest of the app. */
export interface MeetingPorts {
  /** System sound is recorded, so read-aloud must not be playing. */
  pauseReading(): void | Promise<void>;
  /** While true, dictation must not mute other sound: it would silence the call. */
  setDuckingBlocked(blocked: boolean): void;
}

export interface MeetingCaptureOptions {
  dir: string;
  ports: MeetingPorts;
  source: () => CaptureSource;
  now?: () => number;
  freeBytes?: (dir: string) => Promise<number>;
  every?: (ms: number, fn: () => void) => () => void;
  /** Shorter limits, for tests. */
  cap?: { samples: number; warnSamples: number };
}

export interface MeetingCapture {
  state(): MeetingState;
  subscribe(cb: (s: MeetingState) => void): () => void;
  /** Resolves with `recording` or `failed`. Ignored (returns the state) unless idle or failed. */
  start(o: { title: string; only?: MeetingTrack }): Promise<MeetingState>;
  /** Resolves with `idle` (with `saved`) or `failed`. */
  stop(): Promise<MeetingState>;
  get(id: string): Promise<Meeting | undefined>;
  listUnfinished(): Promise<Meeting[]>;
  /** Finished meetings still in the folder: not yet moved into the library. */
  listSaved(): Promise<Meeting[]>;
  recover(id: string): Promise<Meeting | undefined>;
  /** Deletes a meeting from the folder, finished or not: the person asked for it, or the library has it. "no" for a running one, "yes" for one that is not there. */
  discard(id: string): Promise<Erased>;
  /** At launch: deletes what is left of recordings whose deletion could not be finished. */
  clean(): Promise<void>;
  /** The person's own notes, next to the recording. Also while it runs. */
  saveTypedNotes(id: string, text: string): Promise<boolean>;
  typedNotes(id: string): Promise<string>;
  rename(id: string, title: string): Promise<boolean>;
}

const GB = 1024 ** 3;
export const MIN_START_BYTES = 2 * GB;
export const MIN_RUNNING_BYTES = GB / 2;
export const CAP_SAMPLES = 4 * 3600 * MEETING_RATE;
export const CAP_WARN_SAMPLES = (3 * 3600 + 50 * 60) * MEETING_RATE;
export const SILENT_SAMPLES = 10 * MEETING_RATE;
/** Below this RMS (about -70 dBFS) a block counts as no sound. System silence is exact zero. */
export const SILENT_RMS = 0.0003;
/** Ticks (seconds) without a block before the capture counts as lost. */
export const STALL_TICKS = 10;
export const SPACE_EVERY_TICKS = 30;
/** Samples waiting for the disk, at most (2 minutes): memory stays flat even when the disk hangs. */
export const MAX_PENDING = 120 * MEETING_RATE;
