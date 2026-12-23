import type { TranscriptsDeps } from "./api";
import { RATE } from "./chunker";
import { dropEcho } from "./echo";
import { failures } from "./formats";
import { runJob, type JobDeps } from "./job";
import { runMeetingJob, type Track } from "./meeting-job";
import type { Store } from "./store";
import type { Entry, Failure, Segment } from "./types";
import { openPcm } from "./wav-stream";

interface Env {
  d: TranscriptsDeps;
  store: Store;
  clear: NonNullable<JobDeps["clear"]>;
  preempt: NonNullable<JobDeps["preempt"]>;
  settle(id: string, patch: Parameters<Store["update"]>[1]): Promise<Entry | undefined>;
  indexOne(e: Entry): Promise<void>;
  failure(e: unknown): Failure;
  /** A file's transcript is done and saved. */
  afterFile(id: string): void;
}

/** One queued transcription, of a file or of a meeting: the audio is read in pieces and every piece is saved as it comes. */
export function createJob({ d, store, clear, preempt, settle, indexOne, failure, afterFile }: Env): (id: string, signal: AbortSignal) => Promise<void> {
  const deps = (id: string, chunks: JobDeps["chunks"]): JobDeps => ({
    transcribe: d.transcribe,
    clear,
    preempt,
    ...(d.deadlineMs && { deadlineMs: d.deadlineMs }),
    ...(chunks && { chunks }),
    checkpoint: async (done, total, segments) => {
      await store.saveSegments(id, segments);
      await store.update(id, { chunksDone: done, chunksTotal: total });
      d.changed();
    },
  });

  /** Opens the audio and returns the run over it, or nothing when a file is gone. */
  async function prepare(e: Entry, signal: AbortSignal) {
    const { id, language } = e;
    const files = e.kind === "meeting" ? (e.tracks ?? []).map((t) => ({ speaker: t, file: store.audioPath(id, t) })) : [{ speaker: undefined, file: store.audioPath(id) }];
    for (const f of files) if (!(await d.fs.exists(f.file))) return undefined;
    const audio = await Promise.all(files.map(async (f) => ({ speaker: f.speaker, audio: await openPcm(d.fs, f.file) })));
    const saved: Segment[] = await store.segments(id);
    const resume = e.chunksDone > 0 ? { resume: { chunksDone: e.chunksDone, segments: saved } } : {};
    const durationSec = Math.max(0, ...audio.map((a) => a.audio.length)) / RATE;
    const start = () =>
      e.kind === "meeting"
        ? runMeetingJob(deps(id, d.meetingChunks), { tracks: audio as Track[], language, ...resume, signal })
        : runJob(deps(id, d.chunks), { pcm: audio[0]!.audio, language, ...resume, signal });
    return { durationSec, start };
  }

  return async (id, signal) => {
    const e = store.get(id);
    if (!e) return;
    try {
      const ready = await prepare(e, signal);
      if (!ready) {
        await settle(id, { status: "failed", failure: failures.decode(e.sourceName ?? e.title) });
        return;
      }
      await store.update(id, { status: "transcribing", model: d.model(), durationSec: ready.durationSec, failure: undefined });
      d.changed();
      const r = await ready.start();
      const meeting = e.kind === "meeting";
      const segments = meeting && r.status === "done" ? dropEcho(r.segments) : r.segments;
      const patch: Partial<Entry> = { status: r.status, chunksDone: r.chunksDone, chunksTotal: r.chunksTotal };
      if (r.failure) patch.failure = r.failure;
      let saved = true;
      try {
        await store.saveSegments(id, segments);
      } catch (err) {
        saved = false;
        patch.status = "failed";
        patch.failure = failure(err);
      }
      // A meeting's audio stays until the person answers "keep or delete".
      if (meeting && saved && r.status === "done") Object.assign(patch, { audio: "ask", audioAskedAt: d.now() });
      const next = await settle(id, patch);
      if (next && saved) await indexOne(next);
      if (r.status !== "done" || !saved || meeting) return;
      // The audio only waited for the job (and a retry): it goes when the transcript is done.
      await store.dropAudio(id).catch(() => {
        // the audio is removed by the next cleanup
      });
      afterFile(id);
    } catch (err) {
      await settle(id, { status: "failed", failure: failure(err) });
    } finally {
      d.changed();
    }
  };
}
