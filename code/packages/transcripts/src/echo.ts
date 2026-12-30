import type { Segment } from "./types";

/** Lines shorter than this are never dropped: "yes" and "okay" are said by both sides all the time. */
const MIN_WORDS = 4;
/** The share of a line's word pairs that the other side must have said, in the same order within the pair. */
const MATCH = 0.8;

const words = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/['’]/g, "")
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const pairs = (w: readonly string[]) => w.slice(1).map((b, i) => `${w[i]} ${b}`);

/**
 * Drops the "you" lines that are the microphone picking up the speakers: a line that overlaps "others" lines in time and repeats their words. Conservative:
 * short lines, and lines that add words of their own, are kept.
 */
export function dropEcho(segments: readonly Segment[]): Segment[] {
  const others = segments.filter((s) => s.speaker === "others");
  return segments.filter((s) => {
    if (s.speaker !== "you") return true;
    const said = words(s.text);
    if (said.length < MIN_WORDS) return true;
    const near = others.filter((o) => o.start < s.end && o.end > s.start);
    const theirs = new Set(pairs(near.flatMap((o) => words(o.text))));
    const mine = pairs(said);
    return mine.filter((p) => theirs.has(p)).length / mine.length < MATCH;
  });
}
