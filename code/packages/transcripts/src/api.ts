import type { Fs } from "./fs";
import type { JobDeps } from "./job";
import type { MeetingHit, MeetingRow } from "./meetings";
import type { NotesState, NotesView, Summarise } from "./notes";
import type { EntryKind, Failure, Segment, Speaker, Status } from "./types";

export interface TranscriptsDeps {
  dir: string;
  fs: Fs;
  now(): number;
  newId(): string;
  /** The engine, one chunk at a time. */
  transcribe: JobDeps["transcribe"];
  /** True while dictation uses the engine; background jobs wait. */
  busy(): boolean;
  sleep(ms: number): Promise<void>;
  /** The speech model that will be used, for the record. */
  model(): string;
  /** Something a window should redraw. */
  changed(): void;
  /** Sends a file to the OS recycle bin. When absent, or when it throws, the file is not recycled. */
  recycle?(file: string): Promise<void>;
  /** The notes writer, or nothing when notes are off or there is no key. Asked each time a transcript finishes and each time notes are regenerated. */
  notes?(): Summarise | undefined;
  deadlineMs?: JobDeps["deadlineMs"];
  chunks?: JobDeps["chunks"];
  /** Piece lengths for meetings: shorter than for files, so lines of the two tracks alternate. */
  meetingChunks?: JobDeps["chunks"];
}

export interface Row {
  id: string;
  kind?: EntryKind;
  /** A finished meeting whose audio is still waiting for "keep or delete". */
  askAudio?: boolean;
  /** Meetings: when the recording started. */
  startedAt?: number;
  /** Meetings: the saved name for "Others". */
  othersName?: string;
  title: string;
  createdAt: number;
  durationSec: number;
  sourceName?: string;
  language: string;
  status: Status;
  chunksDone: number;
  chunksTotal: number;
  failure?: Failure;
  audioBytes: number;
  audioRemoved: boolean;
  /** Whole days until the transcript is deleted. Means nothing for a meeting: those stay. */
  daysLeft: number;
  /** Place in the waiting line; 0 is running now. */
  queued?: number;
  /** For a search: the words around the first match. */
  snippet?: string;
  /** Where the notes are: being written, written or failed. Absent when none were ever asked for. */
  notesState?: NotesState;
}

export interface Detail extends Row {
  segments: Segment[];
  /** Written by the computer. */
  notes?: NotesView;
  /** Meetings: typed by the person. */
  typedNotes?: string;
}

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; failure: Failure };

export interface Transcripts {
  readonly ready: Promise<void>;
  /** Set when the manifest was written by a newer version (nothing can be changed) or could not be read (it was moved aside). */
  notice(): { newer: boolean; unreadable?: boolean; recoveredFrom?: string };
  list(o?: { search?: string }): Row[];
  get(id: string): Promise<Detail | undefined>;
  importAudio(a: { name: string; pcm: Int16Array; language: string }): Promise<Outcome<{ id: string }>>;
  /**
   * Takes over the finished track files of a recording (".pcm": raw 16 kHz mono 16-bit little-endian, on the same disk as `dir`) and transcribes them. The
   * sources are deleted only once the transcript is saved; on failure they are left where they were. `key` (the meeting's id) makes a repeated call safe: a
   * cut-off import is finished, a completed one is not added twice. `typedNotes` are saved before the meeting is, and never replace notes the library already has.
   */
  importMeeting(a: { key?: string; title: string; language: string; tracks: Partial<Record<Speaker, string>>; startedAt?: number; typedNotes?: string }): Promise<Outcome<{ id: string }>>;
  /** All meetings, newest first. */
  meetings(): MeetingRow[];
  /** Meetings whose title, typed notes or transcript hold every word of `query`, newest first, with the matching lines. */
  searchMeetings(query: string): MeetingHit[];
  /** The person's own notes, "" when there are none. Rejects when they are there and cannot be read (`get` leaves them out then). */
  typedNotes(id: string): Promise<string>;
  /** Saves the person's own notes of a meeting. False when there is no such meeting. */
  setTypedNotes(id: string, text: string): Promise<boolean>;
  /** Names "Others" in one meeting; an empty name restores the default. False when there is no such meeting. */
  setOthersName(id: string, name: string): Promise<boolean>;
  /** The answer to "keep the audio?": false deletes both tracks now. */
  keepAudio(id: string, keep: boolean): Promise<void>;
  /** Changes the words of one line of a finished transcript. False when there is no such line or the text is empty. */
  editSegment(id: string, index: number, text: string): Promise<boolean>;
  /** The kept audio files of a transcript: a meeting has one per side. */
  audioFiles(id: string): Promise<string[]>;
  /** Continues an interrupted, cancelled or failed job after the chunks already done. */
  resume(id: string): Promise<Outcome>;
  cancel(id: string): Promise<void>;
  /** Writes the notes again. The words and the audio are never touched; a failure keeps the notes written before. */
  writeNotes(id: string): Promise<Outcome>;
  rename(id: string, title: string): Promise<void>;
  /** Deletes the transcript, its words and its audio for good. */
  remove(id: string): Promise<void>;
  /** Deletes the transcripts of all imported files, never a meeting; returns how many. */
  removeAllFiles(): Promise<number>;
  /** Deletes the audio of one transcript (the words stay). Nothing happens for a meeting without a finished text: its audio is the only copy. */
  dropAudio(id: string): Promise<void>;
  /** Deletes the audio of all imported files, never of a meeting; returns how many had some. */
  dropAllAudio(): Promise<number>;
  /** Applies the retention rules now. */
  sweep(): Promise<{ removed: number; audioDropped: number }>;
  /** Imported files, and meetings apart from them. */
  storage(): { audioBytes: number; count: number; meetings: { audioBytes: number; count: number } };
  /** Stops the running job so it can resume at the next start, and waits for it to be saved. */
  dispose(): Promise<void>;
}
