import "../../../shared/i18n/packs/library";
import "../../../shared/i18n/packs/meetings";
import type { Lang, TFn } from "../../../shared/i18n";
import type { MeetingRow } from "../../../shared/meetings/contract";
import { meetingTime, region } from "./date";

/** The Meetings page shows the list, the running recording (this value), or one meeting (its library id). */
export const RECORDING_VIEW = "recording";

/** The library names a meeting after its recording. */
export const libraryId = (meetingId: string): string => `meeting-${meetingId}`;

export const minutesOf = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

/** 8 min, 2 h, 1 h 12 min */
export function lengthLabel(durationSec: number, t: TFn): string {
  const min = minutesOf(durationSec * 1000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return t("meet.lenMin", { m });
  return m ? t("meet.lenBoth", { h, m }) : t("meet.lenHours", { h });
}

const midnight = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);

/** Today, Yesterday, 15 December; with the year when it is not this one. */
const dayNamer =
  (month: "long" | "short") =>
  (ts: number, now: number, { t, locale }: Lang): string => {
    const diff = Math.round((midnight(now) - midnight(ts)) / 86_400_000);
    if (diff <= 0) return t("lib.today");
    if (diff === 1) return t("lib.yesterday");
    const sameYear = new Date(ts).getFullYear() === new Date(now).getFullYear();
    return new Intl.DateTimeFormat(region(locale), { day: "numeric", month, ...(sameYear ? {} : { year: "numeric" }) }).format(ts);
  };

export const dayName = dayNamer("long");
const shortDayName = dayNamer("short");

/** "Today, 15:10" or "8 Dec, 11:30" */
export const whenLabel = (ts: number, now: number, lang: Lang): string => `${shortDayName(ts, now, lang)}, ${meetingTime(lang.locale, ts)}`;

/** The rows, newest first as they come, cut into days. */
export function byDay(rows: readonly MeetingRow[]): { day: number; rows: MeetingRow[] }[] {
  const out: { day: number; rows: MeetingRow[] }[] = [];
  for (const row of rows) {
    const day = midnight(row.startedAt);
    const last = out.at(-1);
    if (last?.day === day) last.rows.push(row);
    else out.push({ day, rows: [row] });
  }
  return out;
}
