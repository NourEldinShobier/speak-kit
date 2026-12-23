import { describe, expect, it } from "vite-plus/test";
import { ENGLISH_LANG } from "../../../shared/i18n";
import type { MeetingRow } from "../../../shared/meetings/contract";
import { byDay, dayName, lengthLabel, minutesOf, whenLabel } from "./list-model";

const now = new Date(2026, 11, 22, 16).getTime();
const at = (y: number, m: number, d: number, h = 9, min = 15) => new Date(y, m, d, h, min).getTime();
const row = (id: string, startedAt: number): MeetingRow => ({ id, title: id, startedAt, durationSec: 60, state: "ready", progress: 1, hasTypedNotes: false, hasAudio: false, askAudio: false });

describe("lengths", () => {
  it("counts minutes, then hours and minutes, and never shows zero", () => {
    expect([5, 480, 4320, 7200].map((s) => lengthLabel(s, ENGLISH_LANG.t))).toEqual(["1 min", "8 min", "1 h 12 min", "2 h"]);
    expect(minutesOf(0)).toBe(1);
  });
});

describe("days", () => {
  it("names today, yesterday, then the date, with the year when it is another one", () => {
    expect(dayName(at(2026, 11, 22, 0, 1), now, ENGLISH_LANG)).toBe("Today");
    expect(dayName(at(2026, 11, 21, 23), now, ENGLISH_LANG)).toBe("Yesterday");
    const date = dayName(at(2026, 11, 15), now, ENGLISH_LANG);
    expect(date).toContain("December");
    expect(date).not.toContain("2026");
    expect(dayName(at(2025, 11, 15), now, ENGLISH_LANG)).toContain("2025");
  });
  it("puts the day before the time in a result", () => {
    expect(whenLabel(at(2026, 11, 22), now, ENGLISH_LANG)).toMatch(/^Today, 0?9:15/);
    expect(whenLabel(at(2026, 11, 8), now, ENGLISH_LANG)).toMatch(/Dec/);
  });
  it("groups the rows by day and keeps their order", () => {
    const days = byDay([row("a", at(2026, 11, 22, 15)), row("b", at(2026, 11, 22, 11)), row("c", at(2026, 11, 21))]);
    expect(days.map((d) => d.rows.map((r) => r.id))).toEqual([["a", "b"], ["c"]]);
  });
});
