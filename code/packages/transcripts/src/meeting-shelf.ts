import type { Transcripts } from "./api";
import { meetingRow, searchMeeting, type MeetingText } from "./meetings";
import type { JobQueue } from "./queue";
import type { Store } from "./store";
import type { Entry } from "./types";

interface Env {
  store: Store;
  queue: JobQueue;
  /** Runs a change and tells the windows. */
  run<T>(fn: () => Promise<T>): Promise<T>;
}

const NO_TEXT: MeetingText = { typed: "", segments: [] };
const OTHERS_NAME = 40;

/** The typed notes and words of every meeting, in memory, with what the Meetings page asks of them. */
export function createMeetingShelf({ store, queue, run }: Env) {
  /** Without `typed`: the notes could not be read. */
  const texts = new Map<string, Partial<MeetingText>>();
  const textOf = (id: string): MeetingText => ({ ...NO_TEXT, ...texts.get(id) });
  const all = () =>
    store
      .list()
      .filter((e) => e.kind === "meeting")
      .map((e) => ({ row: meetingRow(e, textOf(e.id), queue.running === e.id), text: textOf(e.id) }))
      .sort((a, b) => b.row.startedAt - a.row.startedAt);

  /** The notes were just written to disk. */
  const typed = (id: string, text: string) => void texts.set(id, { ...textOf(id), typed: text });

  const api: Pick<Transcripts, "meetings" | "searchMeetings" | "typedNotes" | "setTypedNotes" | "setOthersName"> = {
    meetings: () => all().map((m) => m.row),
    typedNotes: async (id) => (store.get(id)?.kind === "meeting" ? ((await store.typedNotes(id)) ?? "") : ""),
    searchMeetings: (query) => all().flatMap((m) => searchMeeting(m.row, m.text, query) ?? []),
    setTypedNotes: (id, text) =>
      run(async () => {
        if (store.get(id)?.kind !== "meeting" || !(await store.saveTypedNotes(id, text))) return false;
        typed(id, text);
        return true;
      }),
    setOthersName: (id, name) =>
      run(async () => {
        if (store.get(id)?.kind !== "meeting") return false;
        await store.update(id, { othersName: name.replaceAll(/\s+/g, " ").trim().slice(0, OTHERS_NAME).trim() || undefined });
        return true;
      }),
  };

  return {
    api,
    typed,
    forget: (id: string) => void texts.delete(id),
    /** Reads a meeting's words again after they changed. */
    async load(e: Entry): Promise<void> {
      if (e.kind !== "meeting") return;
      // Notes that cannot be read now are missing from the list and the search until the next load; nothing is saved over them.
      const saved = await store.typedNotes(e.id).then(
        (text) => text ?? "",
        () => undefined,
      );
      const segments = await store.segments(e.id);
      if (!store.get(e.id)) return;
      // Notes saved while this was reading are newer than what it read.
      const typed = texts.get(e.id)?.typed ?? saved;
      texts.set(e.id, { segments, ...(typed !== undefined && { typed }) });
    },
    /** The recording's notes for a meeting an earlier import already added: the library's own may be newer, so they win. Rejects when those cannot be read. */
    async adopt(id: string, text: string): Promise<void> {
      if ((await store.typedNotes(id)) !== undefined) return;
      if (await store.saveTypedNotes(id, text)) typed(id, text);
    },
  };
}
