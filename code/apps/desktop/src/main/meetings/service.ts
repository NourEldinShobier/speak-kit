import type { Erased, Meeting, MeetingState, MeetingTrack } from "../../shared/meetings/contract";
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

const UNFINISHED_JOB = ["queued", "transcribing", "interrupted"];

/** The library names a meeting after its recording, so either id finds it. */
const libraryId = (id: string) => (id.startsWith("meeting-") ? id : `meeting-${id}`);
const recordingId = (id: string) => id.replace(/^meeting-/, "");
const inLibrary = (lib: MeetingLibrary, id: string) => lib.list().some((r) => r.id === libraryId(id));

/** Joins the capture to the library: a finished recording becomes a meeting entry, however it ended. */
export function createMeetingService({ capture, library, language, onState, onSilent, onTranscriptReady, warn }: MeetingServiceOptions) {
  let active = false;
  const told = new Set<string>();
  const waiting = new Set<string>();
  /** "Stop and delete": the recording that ends now never reaches the library. */
  let dropping = false;
  const adopting = new Map<string, Promise<Recovered>>();
  /** Everything between the end of a recording and its place in the library, and every save of notes or a title: the quit waits for it. */
  const under = new Set<Promise<unknown>>();
  function hold<T>(p: Promise<T>): Promise<T> {
    under.add(p);
    const gone = () => void under.delete(p);
    p.then(gone, gone);
    return p;
  }

  /** Notes and titles on their way into a recording's folder: the library takes them over only once they have landed. */
  const saving = new Set<Promise<unknown>>();

  /** Runs a change where the meeting is now: in the library, or still in its recording folder. During the hand-over it waits, so nothing is saved to the side that goes away. */
  async function whereItIs<T>(id: string, there: (lib: MeetingLibrary, id: string) => Promise<T>, inFolder: (id: string) => Promise<T>): Promise<T> {
    const lib = await library.catch((e: unknown) => void warn("the library cannot be read", e instanceof Error ? e.message : String(e)));
    const key = recordingId(id);
    for (let p = adopting.get(key); p; p = adopting.get(key)) await p;
    const row = lib?.list().find((r) => r.id === id || r.id === libraryId(id));
    if (lib && row) return there(lib, row.id);
    const p = inFolder(key);
    saving.add(p);
    const gone = () => void saving.delete(p);
    p.then(gone, gone);
    return p;
  }

  async function move(ended: Meeting): Promise<Recovered> {
    try {
      await Promise.allSettled(saving);
      const m = (await capture.get(ended.id)) ?? ended;
      // Read by itself: notes that are there and cannot be read stop the hand-over, and the recording waits for the next try.
      const typedNotes = await capture.typedNotes(m.id);
      const lib = await library;
      // An earlier hand-over was cut off at its end: the sound may be gone from here, but the library has it. The import then only takes the notes.
      const known = inLibrary(lib, m.id);
      if (!known && !m.durationMs) {
        // Without sound there is nothing to add, but notes the person typed are not thrown away: the meeting stays in the unfinished ones.
        if (!typedNotes.trim()) await capture.discard(m.id);
        return { ok: false };
      }
      const r = await lib.importMeeting({ key: m.id, title: m.title, language: language(), tracks: m.files, startedAt: m.startedAt, ...(typedNotes && { typedNotes }) });
      if (!r.ok) return r; // the recording stays in its folder and is tried again at the next start
      if (!known) waiting.add(r.id);
      const erased = await capture.discard(m.id);
      if (erased !== "yes") warn("a recording that is in the library is still in its folder", erased);
      await check();
      return r;
    } catch (e) {
      warn("adding a meeting to the library failed", e instanceof Error ? e.message : String(e));
      return { ok: false };
    }
  }

  function adopt(m: Meeting): Promise<Recovered> {
    let p = adopting.get(m.id);
    if (!p) {
      p = hold(move(m).finally(() => adopting.delete(m.id)));
      adopting.set(m.id, p);
    }
    return p;
  }

  async function check(): Promise<void> {
    if (!waiting.size) return;
    for (const row of (await library).list()) {
      if (!waiting.has(row.id) || UNFINISHED_JOB.includes(row.status)) continue;
      waiting.delete(row.id);
      if (row.status === "done") onTranscriptReady({ id: row.id, title: row.title, durationSec: row.durationSec });
    }
  }

  function changed(s: MeetingState): void {
    active = s.state === "starting" || s.state === "recording" || s.state === "stopping";
    onState(s, active);
    if (s.state === "recording") {
      for (const t of ["you", "others"] as const) {
        const key = `${s.meetingId}:${t}`;
        if (s.silent[t] && !told.has(key)) {
          told.add(key);
          onSilent(t, s.meetingId);
        }
      }
    } else if (s.state === "idle" && s.saved) void (dropping || adopt(s.saved.meeting));
    // A recording that ended with a failure keeps what it had; after a disk write failure it waits for recover or discard.
    else if (s.state === "failed" && s.meetingId && s.reason !== "disk-write" && !dropping) {
      const ended = capture.get(s.meetingId).then((m) => (m?.state === "done" ? adopt(m) : undefined));
      void hold(ended).catch((e: unknown) => warn("adding a meeting to the library failed", e instanceof Error ? e.message : String(e)));
    }
  }

  const unsubscribe = capture.subscribe(changed);
  const settle = async () => {
    while (under.size) await Promise.allSettled(under);
  };

  async function discard(id: string): Promise<Erased> {
    if (adopting.has(id)) return "no";
    const erased = await hold(capture.discard(id));
    if (erased !== "yes") warn("a recording could not be deleted", erased);
    return erased;
  }

  return {
    active: () => active,
    /** A recording has ended and is still on its way into the library, or notes or a title are being saved. */
    pending: () => under.size > 0,
    state: () => capture.state(),
    start: (o: { title: string; only?: MeetingTrack }) => capture.start(o),
    async stop(): Promise<MeetingState> {
      const s = await capture.stop();
      await settle();
      return s;
    },
    async stopAndDelete(): Promise<Erased> {
      dropping = true;
      try {
        const s = await capture.stop();
        let id = s.state === "idle" ? s.saved?.meeting.id : undefined;
        if (s.state === "failed") id = s.meetingId;
        const erased = id ? await discard(id) : "yes";
        await settle();
        return erased;
      } finally {
        dropping = false;
      }
    },
    /** Killed recordings (`unfinished`), and saved ones the library has not taken (`done`): both can be recovered or discarded. */
    async listUnfinished(): Promise<Meeting[]> {
      const saved = (await capture.listSaved()).filter((m) => !adopting.has(m.id));
      const all = [...(await capture.listUnfinished()), ...saved].sort((a, b) => a.startedAt - b.startedAt);
      // A folder the library has taken over and that is still there is not a second meeting.
      const lib = await library.catch((e: unknown) => void warn("the library cannot be read", e instanceof Error ? e.message : String(e)));
      return lib ? all.filter((m) => !inLibrary(lib, m.id)) : all;
    },
    async recover(id: string): Promise<Recovered> {
      const m = await capture.recover(id);
      return m ? adopt(m) : { ok: false };
    },
    discard,
    keepAudio: async (id: string, keep: boolean) => (await library).keepAudio(id, keep),
    /** The person's own notes. `id`: of the recording or of the library; both work at any time. */
    typedNotes: (id: string) => whereItIs(id, (lib, at) => lib.typedNotes(at), capture.typedNotes),
    saveTypedNotes: (id: string, text: string): Promise<boolean> =>
      hold(
        whereItIs(
          id,
          (lib, at) => lib.setTypedNotes(at, text),
          (at) => capture.saveTypedNotes(at, text),
        ),
      ).catch((e: unknown) => {
        warn("saving typed notes failed", e instanceof Error ? e.message : String(e));
        return false;
      }),
    async rename(id: string, title: string): Promise<boolean> {
      const t = title.replaceAll(/\s+/g, " ").trim();
      if (!t) return false;
      return hold(
        whereItIs(
          id,
          async (lib, at) => (await lib.rename(at, t), true),
          (at) => capture.rename(at, t),
        ),
      );
    },
    /** The library changed: a watched transcript may be done. */
    libraryChanged: () => void check(),
    /** At launch: takes in recordings that were saved but never reached the library, and watches the jobs that resume. */
    async init(): Promise<void> {
      await capture.clean();
      for (const row of (await library).list()) if (row.kind === "meeting" && UNFINISHED_JOB.includes(row.status)) waiting.add(row.id);
      for (const m of await capture.listSaved()) await adopt(m);
    },
    /** Before the app quits: saves a running recording and hands it to the library. */
    async shutdown(): Promise<void> {
      if (active) await capture.stop();
      await settle();
    },
    dispose: unsubscribe,
  };
}

export type MeetingService = ReturnType<typeof createMeetingService>;
