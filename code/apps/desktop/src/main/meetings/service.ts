import type { Erased, Meeting, MeetingState, MeetingTrack } from "../../shared/meetings/contract";
import { adopt, changed, check, hold, inLibrary, libraryId, messageOf, recordingId, UNFINISHED_JOB, type Handover, type MeetingLibrary, type MeetingServiceOptions, type Recovered } from "./handover";

export type { MeetingLibrary, MeetingServiceOptions, Recovered } from "./handover";

/** Runs a change where the meeting is now: in the library, or still in its recording folder. During the hand-over it waits, so nothing is saved to the side that goes away. */
async function whereItIs<T>(h: Handover, id: string, change: { there: (lib: MeetingLibrary, id: string) => Promise<T>; inFolder: (id: string) => Promise<T> }): Promise<T> {
  const lib = await h.library.catch((e: unknown) => void h.warn("the library cannot be read", messageOf(e)));
  const key = recordingId(id);
  for (let p = h.adopting.get(key); p; p = h.adopting.get(key)) await p;
  const row = lib?.list().find((r) => r.id === id || r.id === libraryId(id));
  if (lib && row) return change.there(lib, row.id);
  const p = change.inFolder(key);
  h.saving.add(p);
  const gone = () => void h.saving.delete(p);
  p.then(gone, gone);
  return p;
}

const settle = async (h: Handover) => {
  while (h.under.size) await Promise.allSettled(h.under);
};

async function discard(h: Handover, id: string): Promise<Erased> {
  if (h.adopting.has(id)) return "no";
  const erased = await hold(h, h.capture.discard(id));
  if (erased !== "yes") h.warn("a recording could not be deleted", erased);
  return erased;
}

async function stopAndDelete(h: Handover): Promise<Erased> {
  h.dropping = true;
  try {
    const s = await h.capture.stop();
    let id = s.state === "idle" ? s.saved?.meeting.id : undefined;
    if (s.state === "failed") id = s.meetingId;
    const erased = id ? await discard(h, id) : "yes";
    await settle(h);
    return erased;
  } finally {
    h.dropping = false;
  }
}

/** Killed recordings (`unfinished`), and saved ones the library has not taken (`done`): both can be recovered or discarded. */
async function listUnfinished(h: Handover): Promise<Meeting[]> {
  const saved = (await h.capture.listSaved()).filter((m) => !h.adopting.has(m.id));
  const all = [...(await h.capture.listUnfinished()), ...saved].sort((a, b) => a.startedAt - b.startedAt);
  // A folder the library has taken over and that is still there is not a second meeting.
  const lib = await h.library.catch((e: unknown) => void h.warn("the library cannot be read", messageOf(e)));
  return lib ? all.filter((m) => !inLibrary(lib, m.id)) : all;
}

/** Typed notes and titles, wherever the meeting is. */
const textActions = (h: Handover) => ({
  /** The person's own notes. `id`: of the recording or of the library; both work at any time. */
  typedNotes: (id: string) => whereItIs(h, id, { there: (lib, at) => lib.typedNotes(at), inFolder: h.capture.typedNotes }),
  saveTypedNotes: (id: string, text: string): Promise<boolean> =>
    hold(h, whereItIs(h, id, { there: (lib, at) => lib.setTypedNotes(at, text), inFolder: (at) => h.capture.saveTypedNotes(at, text) })).catch((e: unknown) => {
      h.warn("saving typed notes failed", messageOf(e));
      return false;
    }),
  async rename(id: string, title: string): Promise<boolean> {
    const t = title.replaceAll(/\s+/g, " ").trim();
    if (!t) return false;
    return hold(h, whereItIs(h, id, { there: async (lib, at) => (await lib.rename(at, t), true), inFolder: (at) => h.capture.rename(at, t) }));
  },
});

/** The app's start and end. */
const lifeCycle = (h: Handover) => ({
  /** At launch: takes in recordings that were saved but never reached the library, and watches the jobs that resume. */
  async init(): Promise<void> {
    await h.capture.clean();
    for (const row of (await h.library).list()) if (row.kind === "meeting" && UNFINISHED_JOB.includes(row.status)) h.waiting.add(row.id);
    for (const m of await h.capture.listSaved()) await adopt(h, m);
  },
  /** Before the app quits: saves a running recording and hands it to the library. */
  async shutdown(): Promise<void> {
    if (h.active) await h.capture.stop();
    await settle(h);
  },
});

/** Joins the capture to the library: a finished recording becomes a meeting entry, however it ended. */
export function createMeetingService(options: MeetingServiceOptions) {
  const h: Handover = { ...options, active: false, told: new Set(), waiting: new Set(), dropping: false, adopting: new Map(), under: new Set(), saving: new Set() };
  const { capture } = h;
  const unsubscribe = capture.subscribe((s) => changed(h, s));
  return {
    active: () => h.active,
    /** A recording has ended and is still on its way into the library, or notes or a title are being saved. */
    pending: () => h.under.size > 0,
    state: () => capture.state(),
    start: (o: { title: string; only?: MeetingTrack }) => capture.start(o),
    async stop(): Promise<MeetingState> {
      const s = await capture.stop();
      await settle(h);
      return s;
    },
    stopAndDelete: () => stopAndDelete(h),
    listUnfinished: () => listUnfinished(h),
    async recover(id: string): Promise<Recovered> {
      const m = await capture.recover(id);
      return m ? adopt(h, m) : { ok: false };
    },
    discard: (id: string) => discard(h, id),
    keepAudio: async (id: string, keep: boolean) => (await h.library).keepAudio(id, keep),
    ...textActions(h),
    /** The library changed: a watched transcript may be done. */
    libraryChanged: () => void check(h),
    ...lifeCycle(h),
    dispose: unsubscribe,
  };
}

export type MeetingService = ReturnType<typeof createMeetingService>;
