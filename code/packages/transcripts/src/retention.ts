import type { Entry } from "./types";

const DAY = 86_400_000;

/** How long the transcript of an imported file is kept before it is deleted. Meetings have no age limit. */
export const TEXT_DAYS = 30;
/**
 * How long the audio of an imported file that did not finish is kept for a retry (the audio of a finished one is deleted at once), and how long the audio of a meeting
 * waits for the answer to "keep the audio?".
 */
export const AUDIO_DAYS = 7;
/** Most audio of imported files kept in total; above it the oldest is deleted first. Meeting audio is never deleted to save space. */
export const AUDIO_CAP_BYTES = 5 * 1024 ** 3;

/** Work in progress is never swept: it would pull the audio from under the engine. */
const idle = (e: Entry) => e.status === "done" || e.status === "failed" || e.status === "cancelled" || e.status === "interrupted";

export interface Sweep {
  /** Past the text period, or left in the Trash of an earlier version: delete for good. */
  remove: string[];
  /** Past the audio period or over the size cap: delete the audio only. */
  dropAudio: string[];
}

/** A meeting's audio goes by itself in one case only: its text is made and nobody answered "keep the audio?" in time. Without a finished text it is the only copy. */
const unanswered = (e: Entry, now: number) => e.status === "done" && e.audio !== "keep" && now - (e.audioAskedAt ?? e.createdAt) >= AUDIO_DAYS * DAY;

/** What the retention rules say to do now. Pure: the caller does it. */
export function sweep(all: readonly Entry[], now: number): Sweep {
  const files = all.filter((e) => e.kind !== "meeting");
  const out: Sweep = { remove: [], dropAudio: all.filter((e) => e.kind === "meeting" && e.audioBytes > 0 && unanswered(e, now)).map((e) => e.id) };
  for (const e of files) if (e.trashedAt !== undefined || (idle(e) && now - e.createdAt >= TEXT_DAYS * DAY)) out.remove.push(e.id);
  const live = files.filter((e) => e.audioBytes > 0 && idle(e) && !out.remove.includes(e.id)).sort((a, b) => a.createdAt - b.createdAt);
  let total = live.reduce((n, e) => n + e.audioBytes, 0);
  for (const e of live) {
    const spent = e.status === "done" || now - e.createdAt >= AUDIO_DAYS * DAY;
    if (spent || total > AUDIO_CAP_BYTES) {
      out.dropAudio.push(e.id);
      total -= e.audioBytes;
    }
  }
  return out;
}

/** Whole days until the transcript of an imported file is deleted. */
export const daysLeft = (e: Entry, now: number): number => Math.max(0, Math.ceil((e.createdAt + TEXT_DAYS * DAY - now) / DAY));

/** Total size of the kept audio. */
export const audioTotal = (all: readonly Entry[]): number => all.reduce((n, e) => n + e.audioBytes, 0);
