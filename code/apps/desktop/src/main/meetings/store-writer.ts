import { open, rm, stat, truncate, type FileHandle } from "node:fs/promises";
import { MEETING_RATE, type Meeting } from "../../shared/meetings/contract";
import { encodePcm } from "./pcm";
import { ignore } from "../../shared/ignore";
import { logFailed } from "../log-failed";
import type { MeetingWriter } from "./store";
import { getMeeting, inTurn, type Folders, type Manifest } from "./store-folders";

/** The longest difference between the tracks that a failed write explains: a few seconds of samples. */
const MAX_CUT_BYTES = 5 * MEETING_RATE * 2;
/** Data is forced to the disk this often (in appends, about 100 ms each), so a power cut costs seconds. */
const SYNC_EVERY = 50;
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

type Tracks = readonly [you: FileHandle, others: FileHandle];

const writeAll = async (h: FileHandle, b: Buffer) => {
  for (let at = 0; at < b.length;) at += (await h.write(b, at)).bytesWritten;
};

/** Opens both tracks of a new meeting; when one cannot be opened, the folder goes. */
async function openTracks(f: Folders, id: string): Promise<Tracks> {
  const files = f.filesOf(id);
  // No writer means nobody could remove the half-made meeting later. The failed open is the error to report.
  const undo = async (e: unknown): Promise<never> => {
    await rm(f.folder(id), { recursive: true, force: true, maxRetries: 4 }).catch(ignore);
    throw e;
  };
  const you = await open(files.you, "a").catch(undo);
  const others = await open(files.others, "a").catch(async (e: unknown) => {
    await you.close().catch(ignore);
    return undo(e);
  });
  return [you, others];
}

/** The open tracks of one recording. */
function trackFiles([you, others]: Tracks, paths: string[]) {
  let appends = 0;
  let closed = false;
  let broken = false;
  return {
    async append(a: Float32Array, b: Float32Array): Promise<void> {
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
    },
    /** False: the tracks were left as they are, because cutting them to one length would throw sound away. */
    async close(): Promise<boolean> {
      if (closed) return true;
      closed = true;
      return closeTracks([you, others], paths);
    },
  };
}

export async function createWriter(f: Folders, id: string, m: Manifest): Promise<MeetingWriter> {
  const tracks = trackFiles(await openTracks(f, id), Object.values(f.filesOf(id)));
  const inOrder = inTurn();
  return {
    id,
    rename: (title) =>
      inOrder(async () => {
        await f.writeManifest(id, { ...m, title });
        m.title = title;
      }),
    append: (a, b) => inOrder(() => tracks.append(a, b)),
    finish: () =>
      inOrder(async (): Promise<Meeting> => {
        if (!(await tracks.close())) throw new Error("The two tracks do not fit together.");
        await f.writeManifest(id, { ...m, state: "done" });
        m.state = "done";
        return (await getMeeting(f, id))!;
      }),
    abandon: () => inOrder(async () => void (await tracks.close())),
  };
}
