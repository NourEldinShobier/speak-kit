/**
 * Meeting dates: "22 Dec, 14:30", day and time joined with a comma so no language puts "at" between them.
 * The order of day and month follows the user's own region when it speaks the app's language, and the 12 or 24 hour
 * clock follows the system locale, not the app's language.
 */
export const region = (locale: string) => {
  const own = typeof navigator === "undefined" ? "" : navigator.language;
  return own.split("-")[0] === locale.split("-")[0] ? own : locale;
};

const systemCycle = () => new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle;

/** "2:30 AM" on a 12-hour clock and "02:30" on a 24-hour one, as Windows writes them. */
export function meetingTime(locale: string, date: Date | number, hourCycle = systemCycle()): string {
  const hour = hourCycle === "h12" || hourCycle === "h11" ? "numeric" : "2-digit";
  return new Intl.DateTimeFormat(region(locale), { hour, minute: "2-digit", ...(hourCycle ? { hourCycle } : {}) }).format(date);
}

export const meetingDate = (locale: string, date: Date | number, month: "short" | "long" = "short") =>
  `${new Intl.DateTimeFormat(region(locale), { day: "numeric", month }).format(date)}, ${meetingTime(locale, date)}`;
