import { MAX_VERSIONS } from "@speakkit/dictation";
import type { HistoryItem } from "../../../shared/dictation/contract";
import { DICTATION_LANGUAGES, type DictationConfig } from "../../../shared/dictation/settings";
import { SPOKEN_LANGUAGE_LABELS } from "../../../shared/speech-models/config";
import { activeLocale, at as tr } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";

// English keeps its US date and time format.
const dateLocale = () => (activeLocale() === "en" ? "en-US" : activeLocale());

const RETENTION_KEYS = { off: "x.retOff", "24h": "x.ret24h", "7d": "x.ret7d", "30d": "x.ret30d", forever: "x.retForever" } as const;

/** Labels are read at render time, in the language in use. */
export const RETENTION_OPTIONS: { value: DictationConfig["retention"]; label: string }[] = (["off", "24h", "7d", "30d", "forever"] as const).map((value) => ({
  value,
  get label() {
    return tr(RETENTION_KEYS[value]);
  },
}));

const LANGUAGE_LABELS: Readonly<Record<string, string>> = { ...SPOKEN_LANGUAGE_LABELS, keyboard: "Follow keyboard" };

function languageLabel(value: string): string {
  if (activeLocale() === "en") return LANGUAGE_LABELS[value] ?? value;
  if (value === "auto") return tr("rp.auto");
  if (value === "keyboard") return tr("rp.keyboard");
  return new Intl.DisplayNames([activeLocale()], { type: "language" }).of(value) ?? value;
}

export const LANGUAGE_OPTIONS: { value: DictationConfig["language"]; label: string }[] = DICTATION_LANGUAGES.map((value) => ({
  value,
  get label() {
    return languageLabel(value);
  },
}));

export const languageNote = (language: DictationConfig["language"]) => (language === "keyboard" ? "dp.langKeyboard" : "dp.langSpoken") satisfies string;

/** Shown once an entry holds the most versions: the next "Transcribe again" replaces the oldest one that is neither the original nor in use. */
export const versionsCapNote = (count: number): string => (count >= MAX_VERSIONS ? tr("rp.capNote") : "");

/** "9:41 PM" in the person's own clock. */
export const timeText = (at: number) => new Date(at).toLocaleTimeString(dateLocale(), { hour: "numeric", minute: "2-digit" });

const startOfDay = (t: number) => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();

/** "Today", "Yesterday", or the date. */
export function dayLabel(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days <= 0) return tr("x.today");
  if (days === 1) return tr("x.yesterday");
  return new Date(at).toLocaleDateString(dateLocale(), { weekday: "long", month: "long", day: "numeric" });
}

export interface DayGroup {
  label: string;
  items: HistoryItem[];
}

/** Entries are newest first; consecutive ones of the same day share a group. */
export function groupByDay(items: readonly HistoryItem[], now: number): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const label = dayLabel(item.at, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** "notepad.exe" becomes "Notepad". */
export function appName(exe: string | undefined): string {
  const name = (exe ?? "").replace(/\.exe$/i, "");
  return name ? name[0]!.toUpperCase() + name.slice(1) : "";
}

const KEEP_TEXT: Record<DictationConfig["retention"], string> = { off: "", "24h": "for 24 hours", "7d": "for 7 days", "30d": "for 30 days", forever: "until you delete it" };
const OLD_TEXT: Record<DictationConfig["retention"], string> = { off: "", "24h": "24 hours", "7d": "7 days", "30d": "30 days", forever: "" };

/** The sentence under "Nothing dictated yet". */
export function emptyHint(r: DictationConfig["retention"]): string {
  const lead = "Hold the hotkey in any app and speak.";
  if (r === "off") return `${lead} History is off, so nothing is saved.`;
  return r === "forever" ? `${lead} What you dictate shows up here.` : `${lead} What you dictate shows up here ${KEEP_TEXT[r]}.`;
}

export function historyFooter(shown: number, total: number, r: DictationConfig["retention"]): string {
  const old = OLD_TEXT[r] ? ` ${tr("x.footOld", { age: tr(RETENTION_KEYS[r]) })}` : "";
  const all = () => (activeLocale() === "en" ? `${entriesText(total)}.` : tr("x.footAll", { n: total }));
  const count = shown !== total ? tr("x.footShown", { shown, total }) : all();
  return `${count}${old}`;
}

export const entriesText = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

/** The description of the Hotkey row: while the keys are being captured it says how to get out, because every key is taken by the capture. */
export const hotkeyHelp = (capturing: boolean) => (capturing ? "Press the keys you want to use. Esc cancels." : "Works while any app is in front.");

/** The entry that should get keyboard focus after `removed` is deleted: the next one down, else the one above it, else none. */
export function focusAfterDelete(ids: readonly string[], removed: string): string | undefined {
  const i = ids.indexOf(removed);
  return i < 0 ? undefined : (ids[i + 1] ?? ids[i - 1]);
}

/** Part of an entry's text, for the name of its buttons, so a screen reader can tell the rows apart. */
export const entryLabel = (text: string, max = 40): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}\u2026` : flat;
};

/** The program name shown for an entry: its file description when it has one, else the executable name made readable. */
export const rowApp = (item: Pick<HistoryItem, "app" | "appName">): string => item.appName || appName(item.app);

/** Short notes on an entry that did not go the usual way. */
export function rowTags(item: Pick<HistoryItem, "kind" | "outcome">): string[] {
  const tags: string[] = [];
  if (item.kind === "interrupted") tags.push("Cut short");
  if (item.kind === "restored") tags.push("Recovered");
  if (item.outcome === "copied") tags.push("Copied only");
  if (item.outcome === "failed") tags.push("Not inserted");
  return tags;
}

/** How long the entry took to transcribe and how much silence was cut, as short notes; none for an entry from before they were stored. */
export function timingTags(item: Pick<HistoryItem, "timings">): string[] {
  const t = item.timings;
  const tags: string[] = [];
  if (t?.transcribeMs !== undefined) tags.push(`Transcribed in ${t.transcribeMs < 1000 ? `${Math.round(t.transcribeMs)} ms` : `${(t.transcribeMs / 1000).toFixed(1)} s`}`);
  if (t?.pausesDroppedMs) tags.push(`${(t.pausesDroppedMs / 1000).toFixed(1)} s of silence skipped`);
  return tags;
}

/** The selection with `id` ticked or unticked; `null` (selection off) becomes a selection of just that entry. */
export function toggled(picked: ReadonlySet<string> | null, id: string): Set<string> {
  const next = new Set(picked);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The tag under an entry that went through the rewrite pass, or nothing. */
export function rewriteTag(outcome: HistoryItem["rewrite"]): string | undefined {
  switch (outcome) {
    case "rewritten":
      return "Rewritten";
    case "skipped":
      return "Pasted as said (skipped)";
    case "writer-loading":
      return "Pasted as said (writer was loading)";
    case "failed":
      return "Pasted as said, the writer could not be reached";
    case "numbers-only":
      return "Not rewritten, only numbers";
    case "changed-facts":
      return "Pasted as said, the rewrite changed a number";
    case "changed-style":
      return "Pasted as said, the rewrite changed capital letters";
    case "changed-words":
      return "Pasted as said, the rewrite changed words it was not asked to";
    case "writer-replied":
      return "Pasted as said (writer replied instead)";
    case "changed-language":
      return "Pasted as said (writer changed the language)";
    default:
      return undefined;
  }
}

/** The note under an entry that stored corrections changed: the first fix, and how many more. */
export function correctedTag(fixes: readonly { heard: string; correct: string }[]): string {
  const [first] = fixes;
  if (!first) return "";
  const more = fixes.length > 1 ? ` and ${fixes.length - 1} more` : "";
  return `Corrected ${first.heard} → ${first.correct}${more}`;
}

/** "0:06" for a recording length. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "Removed in 3 days" under each history entry. */
export function expiryText(ms: number | null, what = "Removed"): string {
  if (activeLocale() !== "en") {
    if (ms === null) return tr("rp.forever");
    const kind = what === "Kept for" ? "kept" : "gone";
    if (ms < MIN) return tr(`rp.${kind}Soon`);
    if (ms < HOUR) return tr(`rp.${kind}Min`, { n: Math.ceil(ms / MIN) });
    if (ms < DAY) return tr(`rp.${kind}Hour`, { n: Math.ceil(ms / HOUR) });
    return tr(`rp.${kind}Day`, { n: Math.ceil(ms / DAY) });
  }
  if (ms === null) return "Kept for ever";
  if (ms < MIN) return `${what} in less than a minute`;
  if (ms < HOUR) return `${what} in ${plural(Math.ceil(ms / MIN), "minute")}`;
  if (ms < DAY) return `${what} in ${plural(Math.ceil(ms / HOUR), "hour")}`;
  return `${what} in ${plural(Math.ceil(ms / DAY), "day")}`;
}

/** The words around the shortcut's keys in the hint at the top of the page: what to press, and what happens next. A tap-to-start shortcut says press twice; every other mode starts by holding. */
export function usageHint(mode: string, enabled: boolean): { before: string; after: string } {
  const on = enabled ? "" : "Turn dictation on, then ";
  if (mode === "double-tap") return { before: `${on}${on ? "double-tap" : "Double-tap"}`, after: "in any app to start, speak, then press it once to stop." };
  return mode === "toggle"
    ? { before: `${on}${on ? "press" : "Press"}`, after: "in any app to start, speak, then press it again to stop." }
    : { before: `${on}${on ? "hold" : "Hold"}`, after: "in any app, speak, then let go." };
}
