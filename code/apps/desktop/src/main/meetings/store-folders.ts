import { readFile, rm, stat, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { replaceFile } from "@speakkit/transcripts";
import { MEETING_RATE, type Erased, type Meeting, type PerTrack } from "../../shared/meetings/contract";
import { ignore, toNull } from "../../shared/ignore";
import { logFailed } from "../log-failed";

export interface Manifest {
  v: 1;
  title: string;
  startedAt: number;
  state: "recording" | "done";
  /** Deleted, by the person or because the library has it: what is left of the folder goes at the next start, and it is never listed or added. */
  deleted?: true;
}

const safeId = (id: string) => /^[\w-]{1,64}$/.test(id);

/** Runs one piece of work after the other, also after one that failed. */
export function inTurn(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const next = last.then(work, work);
    // The caller gets the failure from `next`; the queue only has to move on.
    last = next.catch(ignore);
    return next;
  };
}

/** Where the files of each meeting are. */
function layout(root: string) {
  const folder = (id: string) => path.join(root, id);
  return {
    root,
    folder,
    manifestFile: (id: string) => path.join(folder(id), "meeting.json"),
    typedFile: (id: string) => path.join(folder(id), "typed-notes.txt"),
    filesOf: (id: string): PerTrack<string> => ({ you: path.join(folder(id), "you.pcm"), others: path.join(folder(id), "others.pcm") }),
  };
}

// A track that is not there counts as empty.
export const sizeOf = async (file: string) => (await stat(file).catch(toNull))?.size ?? 0;

/** What one store reads and writes in the meeting folders. */
export function createFolders(root: string) {
  const at = layout(root);
  /** Windows does not replace a file while it is read, so this store never does both at once. For other programs `replaceFile` tries again. */
  const small = inTurn();

  async function writeSmall(file: string, text: string): Promise<void> {
    const tmp = `${file}.part`;
    await writeFile(tmp, text, { flush: true });
    await small(() => replaceFile(tmp, file));
  }
  const writeManifest = (id: string, m: Manifest) => writeSmall(at.manifestFile(id), JSON.stringify(m));

  async function typedNotes(id: string): Promise<string> {
    if (!safeId(id)) return "";
    return small(() => readFile(at.typedFile(id), "utf8")).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return "";
      throw e;
    });
  }

  /** A folder with audio but no readable manifest still counts, as unfinished. */
  async function read(id: string): Promise<Manifest | undefined> {
    if (!safeId(id)) return undefined;
    try {
      const m = JSON.parse(await small(() => readFile(at.manifestFile(id), "utf8"))) as Manifest;
      if (m.deleted) return undefined;
      if (m.v === 1 && typeof m.title === "string" && Number.isFinite(m.startedAt)) return m;
    } catch {
      // fall through to the folder's own facts
    }
    // No audio file either: there is no meeting here.
    const s = await stat(at.filesOf(id).you).catch(toNull);
    return s ? { v: 1, title: "Meeting", startedAt: Math.round(s.birthtimeMs), state: "recording" } : undefined;
  }

  return { ...at, writeSmall, writeManifest, typedNotes, read };
}

export type Folders = ReturnType<typeof createFolders>;

export async function getMeeting(f: Folders, id: string): Promise<Meeting | undefined> {
  const m = await f.read(id);
  if (!m) return undefined;
  const files = f.filesOf(id);
  const bytes = Math.max(await sizeOf(files.you), await sizeOf(files.others));
  const typed = await f.typedNotes(id).catch((e: unknown) => (logFailed("meeting.typed-notes-read")(e), ""));
  return {
    id,
    title: m.title,
    startedAt: m.startedAt,
    sampleRate: MEETING_RATE,
    durationMs: Math.round((Math.floor(bytes / 2) / MEETING_RATE) * 1000),
    files,
    state: m.state === "done" ? "done" : "unfinished",
    ...(typed.trim() && { typedNotes: typed }),
  };
}

/** Marks the meeting as deleted, then deletes its files, `meeting.json` with the mark last. */
export async function removeMeeting(f: Folders, id: string): Promise<Erased> {
  if (!safeId(id)) return "no";
  const m = await f.read(id);
  // A mark that cannot be written (a full disk) is no reason to keep the files.
  const marked =
    !m ||
    (await f.writeManifest(id, { ...m, deleted: true }).then(
      () => true,
      () => false,
    ));
  try {
    for (const name of await readdir(f.folder(id))) if (name !== "meeting.json") await rm(path.join(f.folder(id), name), { recursive: true, force: true, maxRetries: 4 });
    await rm(f.folder(id), { recursive: true, force: true, maxRetries: 4 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return marked ? "later" : "no";
  }
  return "yes";
}

/** Whether what is left of the folder was marked as deleted. */
export const markedDeleted = async (f: Folders, id: string) =>
  safeId(id) &&
  (await readFile(f.manifestFile(id), "utf8")
    .then((t) => (JSON.parse(t) as Manifest).deleted === true)
    .catch(() => false));

export const meetingIds = (f: Folders) => readdir(f.root).catch(() => [] as string[]);
