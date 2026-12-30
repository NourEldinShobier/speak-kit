import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rm, stat, truncate, writeFile, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { replaceFile } from "@speakkit/transcripts";
import { MEETING_RATE, type Erased, type Meeting, type PerTrack } from "../../shared/meetings/contract";
import { encodePcm } from "./pcm";
import { ignore, toNull } from "../../shared/ignore";
import { logFailed } from "../log-failed";

/**
 * One folder per meeting: `meeting.json` and one raw PCM file per track. Samples are appended as they arrive, so a kill at any moment leaves files that
 * `recover` can use: the only damage possible is a half sample or one track a block longer than the other.
 */
interface Manifest {
  v: 1;
  title: string;
  startedAt: number;
  state: "recording" | "done";
  /** Deleted, by the person or because the library has it: what is left of the folder goes at the next start, and it is never listed or added. */
  deleted?: true;
}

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

/** The longest difference between the tracks that a failed write explains: a few seconds of samples. */
const MAX_CUT_BYTES = 5 * MEETING_RATE * 2;
/** Data is forced to the disk this often (in appends, about 100 ms each), so a power cut costs seconds. */
const SYNC_EVERY = 50;
const safeId = (id: string) => /^[\w-]{1,64}$/.test(id);

/** Runs one piece of work after the other, also after one that failed. */
function inTurn(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const next = last.then(work, work);
    // The caller gets the failure from `next`; the queue only has to move on.
    last = next.catch(ignore);
    return next;
  };
}

/** False: the tracks were left as they are, because cutting them to one length would throw sound away. */
async function closeTracks(handles: FileHandle[], paths: string[]): Promise<boolean> {
  for (const h of handles) {
    await h.datasync().catch(logFailed("meeting.track-sync"));
    await h.close().catch(logFailed("meeting.track-close"));
  }
  // A failed write can leave one track longer, or half a sample: both are cut to the same whole samples.
  const sizes = await Promise.all(
    paths.map((f) =>
      stat(f).then(
        (s) => s.size,
        () => -1,
      ),
    ),
  );
  const [short, long] = [Math.min(...sizes), Math.max(...sizes)];
  if (short < 0 || long - short > MAX_CUT_BYTES || (short === 0 && long > 0)) return false;
  for (const file of paths) await truncate(file, Math.floor(short / 2) * 2).catch(logFailed("meeting.track-cut"));
  return true;
}

export function createMeetingStore(root: string): MeetingStore {
  const folder = (id: string) => path.join(root, id);
  const manifestFile = (id: string) => path.join(folder(id), "meeting.json");
  const typedFile = (id: string) => path.join(folder(id), "typed-notes.txt");
  /** Saves of typed notes and removals run one at a time: the last text wins, and a late save never brings back a deleted folder. */
  const serial = inTurn();
  /** Windows does not replace a file while it is read, so this store never does both at once. For other programs `replaceFile` tries again. */
  const small = inTurn();

  async function typedNotes(id: string): Promise<string> {
    if (!safeId(id)) return "";
    return small(() => readFile(typedFile(id), "utf8")).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return "";
      throw e;
    });
  }
  const filesOf = (id: string): PerTrack<string> => ({ you: path.join(folder(id), "you.pcm"), others: path.join(folder(id), "others.pcm") });
  // A track that is not there counts as empty.
  const sizeOf = async (file: string) => (await stat(file).catch(toNull))?.size ?? 0;

  async function writeManifest(id: string, m: Manifest): Promise<void> {
    const tmp = `${manifestFile(id)}.part`;
    await writeFile(tmp, JSON.stringify(m), { flush: true });
    await small(() => replaceFile(tmp, manifestFile(id)));
  }

  /** Marks the meeting as deleted, then deletes its files, `meeting.json` with the mark last. */
  async function remove(id: string): Promise<Erased> {
    if (!safeId(id)) return "no";
    const m = await read(id);
    // A mark that cannot be written (a full disk) is no reason to keep the files.
    const marked =
      !m ||
      (await writeManifest(id, { ...m, deleted: true }).then(
        () => true,
        () => false,
      ));
    try {
      for (const name of await readdir(folder(id))) if (name !== "meeting.json") await rm(path.join(folder(id), name), { recursive: true, force: true, maxRetries: 4 });
      await rm(folder(id), { recursive: true, force: true, maxRetries: 4 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return marked ? "later" : "no";
    }
    return "yes";
  }

  /** A folder with audio but no readable manifest still counts, as unfinished. */
  async function read(id: string): Promise<Manifest | undefined> {
    if (!safeId(id)) return undefined;
    try {
      const m = JSON.parse(await small(() => readFile(manifestFile(id), "utf8"))) as Manifest;
      if (m.deleted) return undefined;
      if (m.v === 1 && typeof m.title === "string" && Number.isFinite(m.startedAt)) return m;
    } catch {
      // fall through to the folder's own facts
    }
    // No audio file either: there is no meeting here.
    const s = await stat(filesOf(id).you).catch(toNull);
    return s ? { v: 1, title: "Meeting", startedAt: Math.round(s.birthtimeMs), state: "recording" } : undefined;
  }

  async function get(id: string): Promise<Meeting | undefined> {
    const m = await read(id);
    if (!m) return undefined;
    const files = filesOf(id);
    const bytes = Math.max(await sizeOf(files.you), await sizeOf(files.others));
    const typed = await typedNotes(id).catch((e: unknown) => (logFailed("meeting.typed-notes-read")(e), ""));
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

  return {
    get,
    async create(title, startedAt) {
      const id = `${startedAt}-${randomUUID().slice(0, 8)}`;
      const files = filesOf(id);
      await mkdir(folder(id), { recursive: true });
      const m: Manifest = { v: 1, title, startedAt, state: "recording" };
      await writeManifest(id, m);
      // No writer means nobody could remove the half-made meeting later. The failed open is the error to report.
      const undo = async (e: unknown): Promise<never> => {
        await rm(folder(id), { recursive: true, force: true, maxRetries: 4 }).catch(ignore);
        throw e;
      };
      const you = await open(files.you, "a").catch(undo);
      const others = await open(files.others, "a").catch(async (e: unknown) => {
        await you.close().catch(ignore);
        return undo(e);
      });
      let appends = 0;
      let closed = false;
      let broken = false;
      const inOrder = inTurn();
      const writeAll = async (h: FileHandle, b: Buffer) => {
        for (let at = 0; at < b.length;) at += (await h.write(b, at)).bytesWritten;
      };
      /** False: the tracks were left as they are, because cutting them to one length would throw sound away. */
      const close = async (): Promise<boolean> => {
        if (closed) return true;
        closed = true;
        return closeTracks([you, others], [files.you, files.others]);
      };
      return {
        id,
        rename: (title) =>
          inOrder(async () => {
            await writeManifest(id, { ...m, title });
            m.title = title;
          }),
        append: (a, b) =>
          inOrder(async () => {
            // After one failed write nothing more goes in, or the tracks would be offset from there on.
            if (closed || broken) return;
            try {
              await writeAll(you, encodePcm(a));
              await writeAll(others, encodePcm(b));
              if (++appends % SYNC_EVERY === 0) await Promise.all([you.datasync(), others.datasync()]);
            } catch (e) {
              broken = true;
              throw e;
            }
          }),
        finish: () =>
          inOrder(async () => {
            if (!(await close())) throw new Error("The two tracks do not fit together.");
            await writeManifest(id, { ...m, state: "done" });
            m.state = "done";
            return (await get(id))!;
          }),
        abandon: () => inOrder(async () => void (await close())),
      };
    },
    async listUnfinished() {
      const names = await readdir(root).catch(() => [] as string[]);
      const all = await Promise.all(names.map(get));
      return all.filter((m): m is Meeting => m?.state === "unfinished").sort((a, b) => a.startedAt - b.startedAt);
    },
    async listSaved() {
      const names = await readdir(root).catch(() => [] as string[]);
      return (await Promise.all(names.map(get))).filter((m): m is Meeting => m?.state === "done");
    },
    async recover(id) {
      const m = await read(id);
      if (!m) return undefined;
      // Both tracks to the same whole number of samples: the longer one wins, the shorter is filled with silence.
      const files = Object.values(filesOf(id));
      const sizes = await Promise.all(files.map(sizeOf));
      const bytes = Math.floor(Math.max(...sizes) / 2) * 2;
      for (const file of files) {
        await (await open(file, "a")).close();
        await truncate(file, bytes); // extending fills with zeros
      }
      await writeManifest(id, { ...m, state: "done" });
      return get(id);
    },
    saveTypedNotes: (id, text) =>
      serial(async () => {
        if (!(await read(id))) return false;
        const tmp = `${typedFile(id)}.part`;
        await writeFile(tmp, text, { flush: true });
        await small(() => replaceFile(tmp, typedFile(id)));
        return true;
      }),
    typedNotes,
    rename: (id, title) =>
      serial(async () => {
        const m = await read(id);
        if (m) await writeManifest(id, { ...m, title });
        return !!m;
      }),
    remove: (id) => serial(() => remove(id)),
    async clean() {
      for (const id of await readdir(root).catch(() => [] as string[])) {
        const marked =
          safeId(id) &&
          (await readFile(manifestFile(id), "utf8")
            .then((t) => (JSON.parse(t) as Manifest).deleted === true)
            .catch(() => false));
        if (marked) await serial(() => remove(id));
      }
    },
  };
}
