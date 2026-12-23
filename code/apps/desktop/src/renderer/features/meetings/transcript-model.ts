import type { Detail, Segment } from "@speakkit/transcripts";
import type { MeetingRowState } from "../../../shared/meetings/contract";
import type { TFn } from "../../../shared/i18n";
import { minutesOf } from "./list-model";

/** The line that is heard at `sec`: the last one that has started, -1 before the first. Lines come sorted by start. */
export function lineAt(segments: readonly Segment[], sec: number): number {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (segments[mid]!.start <= sec) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

const sameLine = (a: Segment, b: Segment) => a.start === b.start && a.text === b.text && a.speaker === b.speaker;

/** The library sends a whole new transcript with every change. Equal lines keep their identity, so hours of text are not drawn again. */
export function keepLines(old: readonly Segment[] | undefined, fresh: Segment[]): Segment[] {
  if (!old) return fresh;
  const next = fresh.map((s, i) => (old[i] && sameLine(old[i], s) ? old[i] : s));
  return next.length === old.length && next.every((s, i) => s === old[i]) ? (old as Segment[]) : next;
}

/** The same four states the list shows. */
export function textState(d: Pick<Detail, "status" | "queued">): MeetingRowState {
  if (d.status === "done") return "ready";
  if (d.status === "transcribing" || d.queued === 0) return "making";
  return d.status === "queued" ? "waiting" : "failed";
}

export const textProgress = (d: Pick<Detail, "chunksDone" | "chunksTotal">): number => (d.chunksTotal ? Math.floor((100 * Math.min(d.chunksDone, d.chunksTotal)) / d.chunksTotal) : 0);

/** 24 minutes, 2 hours, 1 hour 48 minutes */
export function longLength(durationSec: number, t: TFn): string {
  const min = minutesOf(durationSec * 1000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return t("meet.longMin", { m });
  return m ? t("meet.longBoth", { h, m }) : t("meet.longHours", { h });
}
