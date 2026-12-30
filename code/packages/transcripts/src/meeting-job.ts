import { planSource, RATE, type PcmSource } from "./chunker";
import { DiskFullError } from "./fs";
import { failures } from "./formats";
import { hearPiece, type JobDeps, type JobResult } from "./job";
import type { Failure, Segment, Speaker } from "./types";

export interface Track {
  speaker: Speaker;
  audio: PcmSource;
}

/** Short pieces, so the two sides alternate and an echo lines up with what it echoes. */
const PIECES = { targetSec: 15, maxSec: 20, searchSec: 6 };

/** A piece read past the end of its track is silence. */
const part = async (a: PcmSource, from: number, to: number) => (from < a.length ? a.read(from, Math.min(to, a.length)) : new Int16Array(0));

/** Both tracks as their louder sample, so cuts fall where neither side is talking. */
function loudest(tracks: readonly Track[]): PcmSource {
  return {
    length: Math.max(0, ...tracks.map((t) => t.audio.length)),
    async read(from, to) {
      const out = new Int16Array(to - from);
      for (const t of tracks) (await part(t.audio, from, to)).forEach((v, i) => Math.abs(v) > Math.abs(out[i]!) && (out[i] = v));
      return out;
    },
  };
}

export interface MeetingStart {
  tracks: readonly Track[];
  language: string;
  resume?: { chunksDone: number; segments: Segment[] };
  signal: AbortSignal;
}

/**
 * Transcribes both tracks of a meeting, piece by piece and side by side: every piece of the first track, then the same stretch of the second, so the lines come
 * out in time order and each line holds one speaker. Progress counts piece times track. A piece of pure silence never reaches the engine.
 */
export async function runMeetingJob(deps: JobDeps, { tracks, language, resume, signal }: MeetingStart): Promise<JobResult> {
  // "others" first: at the same moment their words come before the reply.
  const order = [...tracks].sort((a, b) => a.speaker.localeCompare(b.speaker));
  const plan = await planSource(loudest(order), deps.chunks ?? PIECES);
  const units = plan.flatMap((c) => order.map((t) => ({ ...c, track: t })));
  const segments = [...(resume?.segments ?? [])];
  let done = Math.min(resume?.chunksDone ?? 0, units.length);
  const result = (status: JobResult["status"], failure?: Failure): JobResult => ({ status, segments, chunksDone: done, chunksTotal: units.length, ...(failure && { failure }) });

  while (done < units.length) {
    if (signal.aborted) return result(signal.reason === "quit" ? "interrupted" : "cancelled");
    const { from, to, track } = units[done]!;
    let text = "";
    const pcm = await part(track.audio, from, to);
    if (pcm.some((v) => v !== 0)) {
      const heard = await hearPiece(deps, async () => pcm, pcm.length / RATE, language, signal);
      if ("stop" in heard) return result(heard.stop, heard.failure);
      text = heard.text;
    }
    if (text) segments.push({ start: from / RATE, end: (from + pcm.length) / RATE, text, speaker: track.speaker });
    done++;
    try {
      await deps.checkpoint?.(done, units.length, segments);
    } catch (e) {
      done--;
      if (text) segments.pop();
      return result("failed", e instanceof DiskFullError ? failures.diskFull() : failures.failed());
    }
  }
  return result("done");
}
