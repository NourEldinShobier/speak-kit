import type { MeetingState } from "../../../shared/meetings/contract";

export type WarningKind = "cap" | "mic" | "others" | "you";
export const WARNING_TEXT = { cap: "meet.capSoon", mic: "meet.micChanged", others: "meet.noOthers", you: "meet.noYou" } as const;

/** `n` counts the warnings of this window: a new number is a new warning, also of the same kind. */
export interface Warning {
  kind: WarningKind;
  n: number;
}

export interface Warnings {
  meetingId: string;
  reopened: number;
  /** "Microphone changed" has no end of its own: it shows until this time. */
  micUntil: number;
  /** What is wrong now, the newest first. */
  list: readonly Warning[];
}

const CHANGED_MS = 6000;
let count = 0;

/** The warnings after one more state of the recording. */
export function nextWarnings(was: Warnings | null, s: MeetingState, now: number): Warnings | null {
  if (s.state !== "recording") return null;
  const before = was?.meetingId === s.meetingId ? was : { meetingId: s.meetingId, reopened: s.reopened.you, micUntil: 0, list: [] };
  const changed = s.reopened.you > before.reopened;
  const micUntil = changed ? now + CHANGED_MS : before.micUntil;
  const active: Record<WarningKind, boolean> = { cap: s.capWarning, mic: now < micUntil, others: s.silent.others, you: s.silent.you };
  const kept = before.list.filter((w) => active[w.kind] && !(changed && w.kind === "mic"));
  const added = (["cap", "mic", "others", "you"] as const).filter((k) => active[k] && !kept.some((w) => w.kind === k)).map((kind) => ({ kind, n: ++count }));
  const same = !added.length && kept.length === before.list.length;
  return { meetingId: s.meetingId, reopened: s.reopened.you, micUntil, list: same ? before.list : [...added, ...kept] };
}
