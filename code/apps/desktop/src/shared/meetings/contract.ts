import type { MeetingHit, MeetingRow } from "@speakkit/transcripts/pure";

export type { Mark, MeetingHit, MeetingLine, MeetingRow, MeetingRowState } from "@speakkit/transcripts/pure";

/** Meeting capture: the types other parts of the app see, and the messages between main and the hidden recorder page. */
export type MeetingTrack = "you" | "others";
export type PerTrack<T> = Record<MeetingTrack, T>;

export const MEETING_RATE = 16_000;
/** Most characters `saveTypedNotes` takes: give the notes field this `maxLength`. */
export const MAX_TYPED_NOTES = 200_000;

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
  /** What the person typed during the recording; absent when there is nothing. */
  typedNotes?: string;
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
      /** Names of the devices opened at the start, when the source gave them. */
      devices?: Partial<PerTrack<string>> | undefined;
    }
  | { state: "stopping"; meetingId: string }
  | { state: "failed"; reason: MeetingFailure; meetingId?: string };

export const MEETING_TO_PAGE = "meeting-recorder:to-page";
export const MEETING_FROM_PAGE = "meeting-recorder:from-page";

/** `only`: record that one side and leave the other silent (Windows blocks the microphone, or the PC cannot capture its own sound). */
export type ToPage = { type: "open"; only?: MeetingTrack | undefined } | { type: "close" };
export type FromPage =
  | { type: "ready" }
  | { type: "opened"; error?: "mic-denied" | "mic-missing" | "system-audio" | "recorder-window"; devices?: Partial<PerTrack<string>> | undefined }
  /** `at` is the first sample's position since the page opened; both arrays have the same length. */
  | { type: "block"; at: number; you: Float32Array; others: Float32Array }
  | { type: "track"; track: MeetingTrack; status: "lost" | "reopened" }
  | { type: "closed" };

/** The level check of the start dialog. Nothing of it is written to disk. */
export interface MeetingPreview {
  levels: PerTrack<number>;
  devices: Partial<PerTrack<string>>;
  mic: "ok" | "denied" | "missing";
  /** False when this PC cannot record its own sound. */
  system: boolean;
  /** Under 2 GB free: recording cannot start. */
  lowSpace: boolean;
}

/** What to call each side of a meeting in an exported file, in the person's language. */
export type SpeakerLabels = PerTrack<string>;
export type ExportKind = "txt" | "md";
export type Saved = { ok: true; name: string; folder: string } | { ok: false; canceled: boolean };

/** What became of a recording that was to be deleted. "later": a file is in use, the rest goes at the next start. "no": it is still there. */
export type Erased = "yes" | "later" | "no";

/** What the app window may ask of meetings (`window.speakkitMeetings`). */
export interface MeetingsBridge {
  state(): Promise<MeetingState>;
  /** Resolves with `recording` or `failed`. */
  start(o: { title: string; only?: MeetingTrack }): Promise<MeetingState>;
  /** Resolves with `idle` or `failed`, after the meeting is in the transcripts library and its job is queued. */
  stop(): Promise<MeetingState>;
  /** Killed recordings (`unfinished`) and saved ones not yet in the library (`done`). */
  listUnfinished(): Promise<Meeting[]>;
  /** Puts an unfinished meeting into the library. `id` is the transcript's. */
  recover(id: string): Promise<{ ok: true; id: string } | { ok: false }>;
  discard(id: string): Promise<Erased>;
  /** The answer to "keep the audio?" for a transcript id: false deletes both tracks. */
  keepAudio(id: string, keep: boolean): Promise<void>;
  /** Ends the recording and deletes it: nothing reaches the library. */
  stopAndDelete(): Promise<Erased>;
  /** Opens (true) or releases (false) the microphone and computer sound for the start dialog's meters. */
  preview(on: boolean): Promise<void>;
  openSettings(page: "microphone" | "storage"): Promise<void>;
  /** The past meetings, newest first. Fetch again on `speakkitTranscripts.onPush`. */
  list(): Promise<MeetingRow[]>;
  /** Looks in titles, typed notes and transcripts, also for parts of words. Same order as `list`; nothing for an empty query. */
  search(query: string): Promise<MeetingHit[]>;
  /**
   * The person's own notes ("" when there are none). `id` is the recording's (`meetingId`, an unfinished meeting) or the library's (`list`, `recover`): both work at
   * any time, so a page opened during the recording can go on using its id after Stop.
   */
  typedNotes(id: string): Promise<string>;
  /** Saves them all, replacing what was there; the last call wins. False: not saved, try again (also when the meeting is deleted). */
  saveTypedNotes(id: string, text: string): Promise<boolean>;
  /** Changes the title, also while recording. `id` as for `typedNotes`. False for an empty title or an unknown meeting. */
  rename(id: string, title: string): Promise<boolean>;
  /** Names "Others" in this meeting (the library's id), at most 40 characters; "" restores "Others". Read it back from `list` or the transcript's `othersName`. */
  setOthersName(id: string, name: string): Promise<boolean>;
  /** Asks where to save the transcript and writes it there. Typed notes and the saved name for "Others" are added here; `names` are the defaults. */
  saveTranscript(id: string, kind: ExportKind, names: SpeakerLabels): Promise<Saved>;
  /** Asks where to save the kept audio (both sides mixed) as a .wav file. */
  saveAudio(id: string): Promise<Saved>;
  /** Shows the file saved last in its folder. */
  showSaved(): Promise<void>;
  /** Changes the words of one line; the time and speaker stay. */
  editLine(id: string, index: number, text: string): Promise<boolean>;
  /** Up to 30 s of the kept audio from `fromSec`, both sides mixed, 16 kHz mono; null past the end or without audio. */
  audioChunk(id: string, fromSec: number): Promise<Int16Array | null>;
  /** The answer to `onFlush`: everything typed is saved. */
  flushed(): Promise<void>;
  /** The app is about to quit: save what was typed, then call `flushed`. Main waits a short time only. */
  onFlush(cb: () => void): () => void;
  onPreview(cb: (p: MeetingPreview) => void): () => void;
  /** About 10 events per second while recording. */
  onState(cb: (s: MeetingState) => void): () => void;
}
