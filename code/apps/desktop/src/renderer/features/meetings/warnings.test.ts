import { describe, expect, it } from "vite-plus/test";
import type { MeetingState } from "../../../shared/meetings/contract";
import { nextWarnings, type Warnings } from "./warnings";

type Recording = Extract<MeetingState, { state: "recording" }>;
const no = { you: false, others: false };
const rec = (o: Partial<Recording> = {}): Recording => ({
  state: "recording",
  meetingId: "1",
  title: "Call",
  elapsedMs: 0,
  levels: { you: 0, others: 0 },
  silent: no,
  lost: no,
  reopened: { you: 0, others: 0 },
  capWarning: false,
  lowSpace: false,
  ...o,
});
const kinds = (w: Warnings | null) => w?.list.map((x) => x.kind);

describe("nextWarnings", () => {
  it("shows the newest first and drops one when its cause ends", () => {
    let w = nextWarnings(null, rec(), 0);
    w = nextWarnings(w, rec({ silent: { you: false, others: true } }), 100);
    w = nextWarnings(w, rec({ silent: { you: true, others: true } }), 200);
    expect(kinds(w)).toEqual(["you", "others"]);
    w = nextWarnings(w, rec({ silent: { you: false, others: true } }), 300);
    expect(kinds(w)).toEqual(["others"]);
    expect(kinds(nextWarnings(w, rec(), 400))).toEqual([]);
    expect(nextWarnings(w, { state: "idle" }, 400)).toBeNull();
  });

  it("keeps the list and its numbers while nothing changes, and counts a warning that returns as new", () => {
    const quiet = rec({ silent: { you: false, others: true } });
    const a = nextWarnings(null, quiet, 0)!;
    const b = nextWarnings(a, quiet, 100)!;
    expect(b.list).toBe(a.list);
    const again = nextWarnings(nextWarnings(b, rec(), 200), quiet, 300)!;
    expect(again.list[0]!.n).toBeGreaterThan(a.list[0]!.n);
  });

  it("says for 6 s that the microphone changed, but not for a change from before", () => {
    const one = rec({ reopened: { you: 1, others: 0 } });
    expect(kinds(nextWarnings(null, one, 0))).toEqual([]);
    let w = nextWarnings(nextWarnings(null, rec(), 0), one, 1000);
    expect(kinds(w)).toEqual(["mic"]);
    w = nextWarnings(w, one, 6999);
    expect(kinds(w)).toEqual(["mic"]);
    expect(kinds(nextWarnings(w, one, 7000))).toEqual([]);
  });
});
