/**
 * Meeting dates: "22 Dec, 14:30", day and time joined with a comma so no language puts "at" between them.
 * The order of day and month follows the user's own region when it speaks the app's language, and the 12 or 24 hour
 * clock follows the system locale, not the app's language.
 */
const region = (locale: string) => {
  const own = typeof navigator === "undefined" ? "" : navigator.language;
  return own.split("-")[0] === locale.split("-")[0] ? own : locale;
};

export function meetingTime(locale: string, date: Date | number): string {
  const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
  return new Intl.DateTimeFormat(region(locale), { hour: "2-digit", minute: "2-digit", ...(hourCycle ? { hourCycle } : {}) }).format(date);
}

export const meetingDate = (locale: string, date: Date | number, month: "short" | "long" = "short") =>
  `${new Intl.DateTimeFormat(region(locale), { day: "numeric", month }).format(date)}, ${meetingTime(locale, date)}`;
