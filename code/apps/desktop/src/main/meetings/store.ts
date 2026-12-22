import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, truncate, writeFile, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { MEETING_RATE, type Meeting, type PerTrack } from "../../shared/meetings/contract";
import { encodePcm } from "./pcm";

/**
 * One folder per meeting: `meeting.json` and one raw PCM file per track. Samples are appended as they arrive, so a kill at any moment leaves files that
 * `recover` can use: the only damage possible is a half sample or one track a block longer than the other.
 */
interface Manifest {
  v: 1;
  title: string;
  startedAt: number;
  state: "recording" | "done";
}

export interface MeetingWriter {
  id: string;
  /** Appends the same number of samples to both tracks. Calls run in order; rejects when the disk refuses. */
  append(you: Float32Array, others: Float32Array): Promise<void>;
  /** Closes the files and marks the meeting done. */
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
  remove(id: string): Promise<void>;
}

/** Data is forced to the disk this often (in appends, about 100 ms each), so a power cut costs seconds. */
const SYNC_EVERY = 50;
const safeId = (id: string) => /^[\w-]{1,64}$/.test(id);

export function createMeetingStore(root: string): MeetingStore {
  const folder = (id: string) => path.join(root, id);
  const manifestFile = (id: string) => path.join(folder(id), "meeting.json");
  const filesOf = (id: string): PerTrack<string> => ({ you: path.join(folder(id), "you.pcm"), others: path.join(folder(id), "others.pcm") });
  const sizeOf = async (file: string) => (await stat(file).catch(() => undefined))?.size ?? 0;

  async function writeManifest(id: string, m: Manifest): Promise<void> {
    const tmp = `${manifestFile(id)}.part`;
    await writeFile(tmp, JSON.stringify(m), { flush: true });
    await rename(tmp, manifestFile(id));
  }

  /** A folder with audio but no readable manifest still counts, as unfinished. */
  async function read(id: string): Promise<Manifest | undefined> {
    if (!safeId(id)) return undefined;
    try {
      const m = JSON.parse(await readFile(manifestFile(id), "utf8")) as Manifest;
      if (m.v === 1 && typeof m.title === "string" && Number.isFinite(m.startedAt)) return m;
    } catch {
      // fall through to the folder's own facts
    }
    const s = await stat(filesOf(id).you).catch(() => undefined);
    return s ? { v: 1, title: "Meeting", startedAt: Math.round(s.birthtimeMs), state: "recording" } : undefined;
  }

  async function get(id: string): Promise<Meeting | undefined> {
    const m = await read(id);
    if (!m) return undefined;
    const files = filesOf(id);
    const bytes = Math.max(await sizeOf(files.you), await sizeOf(files.others));
    return {
      id,
      title: m.title,
      startedAt: m.startedAt,
      sampleRate: MEETING_RATE,
      durationMs: Math.round((Math.floor(bytes / 2) / MEETING_RATE) * 1000),
      files,
      state: m.state === "done" ? "done" : "unfinished",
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
      const you = await open(files.you, "a");
      const others = await open(files.others, "a");
      let queue: Promise<unknown> = Promise.resolve();
      let appends = 0;
      let closed = false;
      let broken = false;
      const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
        const next = queue.then(work, work);
        queue = next.catch(() => {});
        return next;
      };
      const writeAll = async (h: FileHandle, b: Buffer) => {
        for (let at = 0; at < b.length; ) at += (await h.write(b, at)).bytesWritten;
      };
      const close = async () => {
        if (closed) return;
        closed = true;
        for (const h of [you, others]) {
          await h.datasync().catch(() => {});
          await h.close().catch(() => {});
        }
        // A failed write can leave one track longer, or half a sample: both are cut to the same whole samples.
        const bytes = Math.floor(Math.min(await sizeOf(files.you), await sizeOf(files.others)) / 2) * 2;
        for (const file of [files.you, files.others]) await truncate(file, bytes).catch(() => {});
      };
      return {
        id,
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
            await close();
            await writeManifest(id, { ...m, state: "done" });
            return (await get(id))!;
          }),
        abandon: () => inOrder(close),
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
    async remove(id) {
      if (safeId(id)) await rm(folder(id), { recursive: true, force: true, maxRetries: 4 });
    },
  };
}
