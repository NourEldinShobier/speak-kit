import type { Meeting, MeetingState, MeetingTrack } from "../../shared/meetings/contract";
import type { MeetingCapture } from "./capture";

/** What the library (the transcripts store) does for meetings. */
export interface MeetingLibrary {
  importMeeting(a: {
    key: string;
    title: string;
    language: string;
    tracks: { you: string; others: string };
    startedAt: number;
    typedNotes?: string;
  }): Promise<{ ok: true; id: string } | { ok: false }>;
  list(): readonly { id: string; kind?: "file" | "meeting"; status: string; title: string; durationSec: number }[];
  /** Rejects when notes are there and cannot be read. */
  typedNotes(id: string): Promise<string>;
  keepAudio(id: string, keep: boolean): Promise<void>;
  setTypedNotes(id: string, text: string): Promise<boolean>;
  rename(id: string, title: string): Promise<void>;
}

export interface MeetingServiceOptions {
  capture: MeetingCapture;
  library: Promise<MeetingLibrary>;
  language(): string;
  /** Every state of the capture, with whether a meeting is under way. */
  onState(s: MeetingState, active: boolean): void;
  /** A track has had no sound for 10 s: once per track and meeting. */
  onSilent(track: MeetingTrack, meetingId: string): void;
  /** `id` is the library's. */
  onTranscriptReady(t: { id: string; title: string; durationSec: number }): void;
  warn(title: string, detail: string): void;
}

export type Recovered = { ok: true; id: string } | { ok: false };

export const UNFINISHED_JOB = ["queued", "transcribing", "interrupted"];

/** The library names a meeting after its recording, so either id finds it. */
export const libraryId = (id: string) => (id.startsWith("meeting-") ? id : `meeting-${id}`);
export const recordingId = (id: string) => id.replace(/^meeting-/, "");
export const inLibrary = (lib: MeetingLibrary, id: string) => lib.list().some((r) => r.id === libraryId(id));
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What one service knows while it runs. */
export interface Handover extends MeetingServiceOptions {
  active: boolean;
  told: Set<string>;
  waiting: Set<string>;
  /** "Stop and delete": the recording that ends now never reaches the library. */
  dropping: boolean;
  adopting: Map<string, Promise<Recovered>>;
  /** Everything between the end of a recording and its place in the library, and every save of notes or a title: the quit waits for it. */
  under: Set<Promise<unknown>>;
  /** Notes and titles on their way into a recording's folder: the library takes them over only once they have landed. */
  saving: Set<Promise<unknown>>;
}

export function hold<T>(h: Handover, p: Promise<T>): Promise<T> {
  h.under.add(p);
  const gone = () => void h.under.delete(p);
  p.then(gone, gone);
  return p;
}

async function move(h: Handover, ended: Meeting): Promise<Recovered> {
  try {
    await Promise.allSettled(h.saving);
    const m = (await h.capture.get(ended.id)) ?? ended;
    // Read by itself: notes that are there and cannot be read stop the hand-over, and the recording waits for the next try.
    const typedNotes = await h.capture.typedNotes(m.id);
    const lib = await h.library;
    // An earlier hand-over was cut off at its end: the sound may be gone from here, but the library has it. The import then only takes the notes.
    const known = inLibrary(lib, m.id);
    if (!known && !m.durationMs) {
      // Without sound there is nothing to add, but notes the person typed are not thrown away: the meeting stays in the unfinished ones.
      if (!typedNotes.trim()) await h.capture.discard(m.id);
      return { ok: false };
    }
    const r = await lib.importMeeting({ key: m.id, title: m.title, language: h.language(), tracks: m.files, startedAt: m.startedAt, ...(typedNotes && { typedNotes }) });
    if (!r.ok) return r; // the recording stays in its folder and is tried again at the next start
    if (!known) h.waiting.add(r.id);
    const erased = await h.capture.discard(m.id);
    if (erased !== "yes") h.warn("a recording that is in the library is still in its folder", erased);
    await check(h);
    return r;
  } catch (e) {
    h.warn("adding a meeting to the library failed", messageOf(e));
    return { ok: false };
  }
}

export function adopt(h: Handover, m: Meeting): Promise<Recovered> {
  let p = h.adopting.get(m.id);
  if (!p) {
    p = hold(
      h,
      move(h, m).finally(() => h.adopting.delete(m.id)),
    );
    h.adopting.set(m.id, p);
  }
  return p;
}

export async function check(h: Handover): Promise<void> {
  if (!h.waiting.size) return;
  for (const row of (await h.library).list()) {
    if (!h.waiting.has(row.id) || UNFINISHED_JOB.includes(row.status)) continue;
    h.waiting.delete(row.id);
    if (row.status === "done") h.onTranscriptReady({ id: row.id, title: row.title, durationSec: row.durationSec });
  }
}

function tellSilent(h: Handover, s: Extract<MeetingState, { state: "recording" }>): void {
  for (const t of ["you", "others"] as const) {
    const key = `${s.meetingId}:${t}`;
    if (s.silent[t] && !h.told.has(key)) {
      h.told.add(key);
      h.onSilent(t, s.meetingId);
    }
  }
}

export function changed(h: Handover, s: MeetingState): void {
  h.active = s.state === "starting" || s.state === "recording" || s.state === "stopping";
  h.onState(s, h.active);
  if (s.state === "recording") tellSilent(h, s);
  else if (s.state === "idle" && s.saved) void (h.dropping || adopt(h, s.saved.meeting));
  // A recording that ended with a failure keeps what it had; after a disk write failure it waits for recover or discard.
  else if (s.state === "failed" && s.meetingId && s.reason !== "disk-write" && !h.dropping) {
    const ended = h.capture.get(s.meetingId).then((m) => (m?.state === "done" ? adopt(h, m) : undefined));
    void hold(h, ended).catch((e: unknown) => h.warn("adding a meeting to the library failed", messageOf(e)));
  }
}
