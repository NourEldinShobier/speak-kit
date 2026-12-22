import type { Meeting, MeetingState, MeetingTrack } from "../../shared/meetings/contract";
import type { MeetingCapture } from "./capture";

/** What the library (the transcripts store) does for meetings. */
export interface MeetingLibrary {
  importMeeting(a: { key: string; title: string; language: string; tracks: { you: string; others: string } }): Promise<{ ok: true; id: string } | { ok: false }>;
  list(): readonly { id: string; kind?: "file" | "meeting"; status: string; title: string }[];
  keepAudio(id: string, keep: boolean): Promise<void>;
}

export interface MeetingServiceOptions {
  capture: MeetingCapture;
  library: Promise<MeetingLibrary>;
  language(): string;
  /** Every state of the capture, with whether a meeting is under way. */
  onState(s: MeetingState, active: boolean): void;
  /** A track has had no sound for 10 s: once per track and meeting. */
  onSilent(track: MeetingTrack, meetingId: string): void;
  onTranscriptReady(t: { id: string; title: string }): void;
  warn(title: string, detail: string): void;
}

export type Recovered = { ok: true; id: string } | { ok: false };

const UNFINISHED_JOB = ["queued", "running", "interrupted"];

/** Joins the capture to the library: a finished recording becomes a meeting entry, however it ended. */
export function createMeetingService({ capture, library, language, onState, onSilent, onTranscriptReady, warn }: MeetingServiceOptions) {
  let active = false;
  const told = new Set<string>();
  const waiting = new Set<string>();
  /** "Stop and delete": the recording that ends now never reaches the library. */
  let dropping = false;
  const adopting = new Map<string, Promise<Recovered>>();
  /** Everything between the end of a recording and its place in the library: the quit waits for it. */
  const under = new Set<Promise<unknown>>();
  function hold<T>(p: Promise<T>): Promise<T> {
    under.add(p);
    const gone = () => void under.delete(p);
    p.then(gone, gone);
    return p;
  }

  async function move(m: Meeting): Promise<Recovered> {
    try {
      if (!m.durationMs) {
        await capture.remove(m.id);
        return { ok: false };
      }
      const lib = await library;
      const r = await lib.importMeeting({ key: m.id, title: m.title, language: language(), tracks: m.files });
      if (!r.ok) return r; // the recording stays in its folder and is tried again at the next start
      waiting.add(r.id);
      await capture.remove(m.id);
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
      if (row.status === "done") onTranscriptReady({ id: row.id, title: row.title });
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
    } else if (s.state === "idle" && s.saved) void (dropping ? hold(capture.discard(s.saved.meeting.id)) : adopt(s.saved.meeting));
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

  return {
    active: () => active,
    /** A recording has ended and is still on its way into the library. */
    pending: () => under.size > 0,
    state: () => capture.state(),
    start: (o: { title: string; only?: MeetingTrack }) => capture.start(o),
    async stop(): Promise<MeetingState> {
      const s = await capture.stop();
      await settle();
      return s;
    },
    async stopAndDelete(): Promise<void> {
      dropping = true;
      try {
        const s = await capture.stop();
        if (s.state === "failed" && s.meetingId) await capture.discard(s.meetingId);
        await settle();
      } finally {
        dropping = false;
      }
    },
    /** Killed recordings (`unfinished`), and saved ones the library has not taken (`done`): both can be recovered or discarded. */
    async listUnfinished(): Promise<Meeting[]> {
      const saved = (await capture.listSaved()).filter((m) => !adopting.has(m.id));
      return [...(await capture.listUnfinished()), ...saved].sort((a, b) => a.startedAt - b.startedAt);
    },
    async recover(id: string): Promise<Recovered> {
      const m = await capture.recover(id);
      return m ? adopt(m) : { ok: false };
    },
    discard: async (id: string) => !adopting.has(id) && capture.discard(id),
    keepAudio: async (id: string, keep: boolean) => (await library).keepAudio(id, keep),
    /** The library changed: a watched transcript may be done. */
    libraryChanged: () => void check(),
    /** At launch: takes in recordings that were saved but never reached the library, and watches the jobs that resume. */
    async init(): Promise<void> {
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
