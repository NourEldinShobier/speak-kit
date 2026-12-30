import { tokenize } from "./search";
import type { Entry, Segment, Speaker } from "./types";

/** What the Meetings page reads of a meeting besides its manifest row, kept in memory for the list and the search. */
export interface MeetingText {
  /** What the person typed. Never the computer-written `notes`. */
  typed: string;
  segments: readonly Segment[];
}

/** waiting: another text is being made first; failed: there is no text and Try again (`resume`) works. */
export type MeetingRowState = "waiting" | "making" | "failed" | "ready";

export interface MeetingRow {
  id: string;
  title: string;
  /** When the recording started. */
  startedAt: number;
  durationSec: number;
  state: MeetingRowState;
  /** 0 to 1, how much of the text is made. */
  progress: number;
  /** The first line of the typed notes, else the first words said; absent when there is neither. */
  preview?: { from: "notes" | "words"; text: string };
  hasTypedNotes: boolean;
  hasAudio: boolean;
  /** The text is ready and "Keep the audio?" has no answer yet. */
  askAudio: boolean;
  /** The saved name for "Others" in this meeting. */
  othersName?: string;
}

/** A stretch to mark, as character positions. */
export interface Mark {
  from: number;
  to: number;
}

export interface MeetingLine {
  source: "notes" | Speaker;
  /** Lines of the transcript: seconds from the start. */
  at?: number;
  /** Place among the transcript's segments, or among the lines of the typed notes. */
  index: number;
  /** The line, cut around the first match when it is long. */
  text: string;
  marks: Mark[];
}

export interface MeetingHit extends MeetingRow {
  titleMarks: Mark[];
  /** The first matching lines, typed notes before the transcript. */
  lines: MeetingLine[];
  /** Matching lines that are not in `lines`. */
  more: number;
}

const LINES = 2;
const PREVIEW = 200;
const SPAN = 160;
/** Text kept before the first match when a line is cut: little, so the match stays visible in a narrow row. */
const BEFORE = 30;

export const startOf = (e: Entry): number => e.startedAt ?? Math.max(0, e.createdAt - Math.round(e.durationSec * 1000));

const cut = (text: string) => text.replaceAll(/\s+/g, " ").trim().slice(0, PREVIEW);

function previewOf(e: Entry, t: MeetingText): MeetingRow["preview"] {
  const note = t.typed.split("\n").find((l) => l.trim());
  if (note) return { from: "notes", text: cut(note) };
  const said = e.status === "done" ? t.segments.find((s) => s.text.trim()) : undefined;
  return said && { from: "words", text: cut(said.text) };
}

/** `running`: the engine works on this one now. */
export function meetingRow(e: Entry, t: MeetingText, running: boolean): MeetingRow {
  const state = e.status === "done" ? "ready" : running || e.status === "transcribing" ? "making" : e.status === "queued" ? "waiting" : "failed";
  const preview = previewOf(e, t);
  return {
    id: e.id,
    title: e.title,
    startedAt: startOf(e),
    durationSec: e.durationSec,
    state,
    progress: state === "ready" ? 1 : e.chunksTotal ? Math.min(1, e.chunksDone / e.chunksTotal) : 0,
    ...(preview && { preview }),
    hasTypedNotes: !!t.typed.trim(),
    hasAudio: e.audioBytes > 0,
    askAudio: e.audio === "ask",
    ...(e.othersName && { othersName: e.othersName }),
  };
}

/** Lower case with every character at its old position, so marks fit the original text. */
function fold(text: string): string {
  const low = text.toLowerCase();
  if (low.length === text.length) return low;
  return Array.from(text, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
}

interface Found {
  terms: Set<string>;
  marks: Mark[];
}

function find(text: string, terms: readonly string[]): Found {
  const hay = fold(text);
  const found: Found = { terms: new Set(), marks: [] };
  const all: Mark[] = [];
  for (const t of terms)
    for (let i = hay.indexOf(t); i >= 0; i = hay.indexOf(t, i + t.length)) {
      found.terms.add(t);
      all.push({ from: i, to: i + t.length });
    }
  for (const m of all.sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = found.marks.at(-1);
    if (last && m.from <= last.to) last.to = Math.max(last.to, m.to);
    else found.marks.push(m);
  }
  return found;
}

/** A long line cut around its first match, with an ellipsis where text was left out. */
function clip(text: string, marks: readonly Mark[]): Pick<MeetingLine, "text" | "marks"> {
  if (text.length <= SPAN) return { text, marks: [...marks] };
  const from = Math.max(0, Math.min((marks[0]?.from ?? 0) - BEFORE, text.length - SPAN));
  const to = from + SPAN;
  const lead = from > 0 ? "…" : "";
  return {
    text: `${lead}${text.slice(from, to)}${to < text.length ? "…" : ""}`,
    marks: marks.filter((m) => m.from < to).map((m) => ({ from: m.from - from + lead.length, to: Math.min(m.to, to) - from + lead.length })),
  };
}

/**
 * Looks for every word of `query`, also as a part of a word, in the title, the typed notes and the transcript of one meeting. All words must occur somewhere in the
 * meeting; the lines shown are those with all of them, or with any of them when no single line has all.
 */
export function searchMeeting(row: MeetingRow, t: MeetingText, query: string): MeetingHit | undefined {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return undefined;
  const title = find(row.title, terms);
  const seen = new Set(title.terms);
  const matching: { line: Omit<MeetingLine, "text" | "marks">; text: string; found: Found }[] = [];
  const look = (line: Omit<MeetingLine, "text" | "marks">, text: string) => {
    const found = find(text, terms);
    if (!found.marks.length) return;
    for (const x of found.terms) seen.add(x);
    matching.push({ line, text, found });
  };
  t.typed.split("\n").forEach((text, index) => look({ source: "notes", index }, text.trim()));
  t.segments.forEach((s, index) => look({ source: s.speaker ?? "others", at: s.start, index }, s.text.trim()));
  if (seen.size < terms.length) return undefined;
  const full = matching.filter((m) => m.found.terms.size === terms.length);
  const shown = full.length ? full : matching;
  return {
    ...row,
    titleMarks: title.marks,
    lines: shown.slice(0, LINES).map((m) => ({ ...m.line, ...clip(m.text, m.found.marks) })),
    more: Math.max(0, shown.length - LINES),
  };
}
