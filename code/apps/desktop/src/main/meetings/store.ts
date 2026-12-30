import { randomUUID } from "node:crypto";
import { mkdir, open, truncate } from "node:fs/promises";
import type { Erased, Meeting } from "../../shared/meetings/contract";
import { createFolders, getMeeting, inTurn, markedDeleted, meetingIds, removeMeeting, sizeOf, type Folders, type Manifest } from "./store-folders";
import { createWriter } from "./store-writer";

/**
 * One folder per meeting: `meeting.json` and one raw PCM file per track. Samples are appended as they arrive, so a kill at any moment leaves files that
 * `recover` can use: the only damage possible is a half sample or one track a block longer than the other.
 */
export interface MeetingWriter {
  id: string;
  /** Appends the same number of samples to both tracks. Calls run in order; rejects when the disk refuses. */
  append(you: Float32Array, others: Float32Array): Promise<void>;
  rename(title: string): Promise<void>;
  /** Closes the files and marks the meeting done. Rejects when the tracks do not fit together: the meeting stays unfinished, for `recover`. */
  finish(): Promise<Meeting>;
  /** Closes the files and leaves the meeting unfinished, for a later recover or discard. */
  abandon(): Promise<void>;
}

export interface MeetingStore {
  create(title: string, startedAt: number): Promise<MeetingWriter>;
  get(id: string): Promise<Meeting | undefined>;
  listUnfinished(): Promise<Meeting[]>;
  listSaved(): Promise<Meeting[]>;
  recover(id: string): Promise<Meeting | undefined>;
  /** Saves what the person typed, running or not. False when the meeting is gone. */
  saveTypedNotes(id: string, text: string): Promise<boolean>;
  /** "" when there are none; rejects when they are there and cannot be read. */
  typedNotes(id: string): Promise<string>;
  /** For a meeting that is not being recorded; a running one goes through its writer. */
  rename(id: string, title: string): Promise<boolean>;
  /** "yes": the folder is gone. "later": something holds a file; the meeting is marked and `clean` deletes the rest. "no": nothing could be changed. */
  remove(id: string): Promise<Erased>;
  /** Deletes what is left of folders that `remove` could not finish. */
  clean(): Promise<void>;
}

async function createMeeting(f: Folders, title: string, startedAt: number): Promise<MeetingWriter> {
  const id = `${startedAt}-${randomUUID().slice(0, 8)}`;
  await mkdir(f.folder(id), { recursive: true });
  const m: Manifest = { v: 1, title, startedAt, state: "recording" };
  await f.writeManifest(id, m);
  return createWriter(f, id, m);
}

const allMeetings = async (f: Folders) => Promise.all((await meetingIds(f)).map((id) => getMeeting(f, id)));

async function recoverMeeting(f: Folders, id: string): Promise<Meeting | undefined> {
  const m = await f.read(id);
  if (!m) return undefined;
  // Both tracks to the same whole number of samples: the longer one wins, the shorter is filled with silence.
  const files = Object.values(f.filesOf(id));
  const sizes = await Promise.all(files.map(sizeOf));
  const bytes = Math.floor(Math.max(...sizes) / 2) * 2;
  for (const file of files) {
    await (await open(file, "a")).close();
    await truncate(file, bytes); // extending fills with zeros
  }
  await f.writeManifest(id, { ...m, state: "done" });
  return getMeeting(f, id);
}

export function createMeetingStore(root: string): MeetingStore {
  const f = createFolders(root);
  /** Saves of typed notes and removals run one at a time: the last text wins, and a late save never brings back a deleted folder. */
  const serial = inTurn();
  return {
    get: (id) => getMeeting(f, id),
    create: (title, startedAt) => createMeeting(f, title, startedAt),
    listUnfinished: async () => (await allMeetings(f)).filter((m): m is Meeting => m?.state === "unfinished").sort((a, b) => a.startedAt - b.startedAt),
    listSaved: async () => (await allMeetings(f)).filter((m): m is Meeting => m?.state === "done"),
    recover: (id) => recoverMeeting(f, id),
    saveTypedNotes: (id, text) =>
      serial(async () => {
        if (!(await f.read(id))) return false;
        await f.writeSmall(f.typedFile(id), text);
        return true;
      }),
    typedNotes: f.typedNotes,
    rename: (id, title) =>
      serial(async () => {
        const m = await f.read(id);
        if (m) await f.writeManifest(id, { ...m, title });
        return !!m;
      }),
    remove: (id) => serial(() => removeMeeting(f, id)),
    async clean() {
      for (const id of await meetingIds(f)) if (await markedDeleted(f, id)) await serial(() => removeMeeting(f, id));
    },
  };
}
