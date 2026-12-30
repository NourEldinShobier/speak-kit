import type { Voice } from "@speakkit/protocol";
import type { IconName } from "@speakkit/ui";
import type { DictationTab, Page } from "../../../shared/ipc";
import type { DocMeta } from "../../../shared/library/contract";
import type { MeetingRow } from "../../../shared/meetings/contract";
import { whenLabel } from "../meetings";
import { allItems } from "../../routes";
import { ENGLISH, type Translator } from "../../i18n";

export type PaletteGroup = "Pages" | "Readings" | "Meetings" | "Actions" | "Voices";
export type PaletteAction =
  | { type: "nav"; page: Page; tab?: DictationTab }
  | { type: "open-doc"; id: string }
  | { type: "open-meeting"; id: string }
  | { type: "record-meeting" }
  | { type: "preview"; voice: string };

export interface Command {
  id: string;
  group: PaletteGroup;
  title: string;
  /** What will happen when it runs, shown on the best-match card before anything is run. */
  does: string;
  hint?: string;
  icon: IconName;
  keywords?: string;
  action: PaletteAction;
}

/** Commands shown under "Recent" until the person has run any. */
export const DEFAULT_RECENT = ["page-dictation", "page-library", "page-voices"];
export const MAX_RECENT_COMMANDS = 3;
const MAX_RESULTS = 30;
const READ_WORDS_PER_MIN = 160;

const pageCommands = ({ t, label }: Translator) => {
  const pages = allItems().map<Command>((i) => ({
    id: `page-${i.page}`,
    group: "Pages",
    title: t("pal.openPage", { label: label(`page.${i.page}`, i.label) }),
    does: t("pal.openPageDoes", { label: label(`page.${i.page}`, i.label) }),
    icon: i.icon,
    keywords: i.keywords,
    action: { type: "nav", page: i.page },
  }));
  const speechModels: Command = {
    id: "page-dictation-models",
    group: "Pages",
    title: t("pal.openModels"),
    does: t("pal.openModelsDoes"),
    icon: "package",
    keywords: "speech model download whisper parakeet compare import disk performance engine engines",
    action: { type: "nav", page: "dictation", tab: "models" },
  };
  const appStyles: Command = {
    id: "page-dictation-apps",
    group: "Pages",
    title: t("pal.openAppStyles"),
    does: t("pal.openAppStylesDoes"),
    icon: "keyboard",
    keywords: "apps app styles writing style per site polish",
    action: { type: "nav", page: "dictation" },
  };
  return [...pages, speechModels, appStyles];
};

const readingCommands = (docs: DocMeta[], { t }: Translator) => {
  const readings = docs.map<Command>((d) => ({
    id: `d-${d.id}`,
    group: "Readings",
    title: d.title,
    does: t("pal.readingDoes"),
    hint: t("pal.minutes", { n: Math.max(1, Math.round(d.wordCount / READ_WORDS_PER_MIN)) }),
    icon: "book",
    keywords: d.origin,
    action: { type: "open-doc", id: d.id },
  }));
  return readings;
};

const voiceCommands = (voices: Voice[], { t }: Translator) => {
  const voiceCommands = voices.map<Command>((v) => ({
    id: `v-${v.id}`,
    group: "Voices",
    title: v.name,
    does: t("pal.voiceDoes"),
    hint: t("pal.voiceHint"),
    icon: "microphone",
    keywords: `voice preview ${v.id} ${v.lang === "en-US" ? "us" : "uk"} ${v.gender} ${v.traits ?? ""}`,
    action: { type: "preview", voice: v.id },
  }));
  return voiceCommands;
};

/** Past meetings by title only: their words and notes are searched on the Meetings page. */
const meetingCommands = (meetings: MeetingRow[], tr: Translator) => {
  const now = Date.now();
  return meetings.map<Command>((m) => {
    const when = whenLabel(m.startedAt, now, tr);
    // The best match shows `does`, the rows show `hint`: titles repeat, so both tell which meeting it is.
    return { id: `m-${m.id}`, group: "Meetings", title: m.title, does: when, hint: when, icon: "users", action: { type: "open-meeting", id: m.id } };
  });
};

const recordCommand = ({ t }: Translator): Command => ({
  id: "record-meeting",
  group: "Actions",
  title: t("meet.record"),
  does: t("meet.palRecordDoes"),
  hint: t("meet.palRecordDoes"),
  icon: "microphone",
  keywords: "call meeting recording",
  action: { type: "record-meeting" },
});

/** Every command in the given language (English by default); the group ids stay English, the screen translates them. */
export function buildCommands(voices: Voice[] = [], docs: DocMeta[] = [], { tr = ENGLISH, meetings = [] }: { tr?: Translator; meetings?: MeetingRow[] } = {}): Command[] {
  return [...pageCommands(tr), ...readingCommands(docs, tr), ...meetingCommands(meetings, tr), recordCommand(tr), ...voiceCommands(voices, tr)];
}

/** Cost of a title match: none at the start, 1 at a word start, 3 inside a word. */
function matchCost(title: string, at: number): number {
  if (at === 0) return 0;
  return title[at - 1] === " " ? 1 : 3;
}

/** Every query word must occur in the title or keywords; title matches rank first, earlier matches before later ones. An empty query matches nothing. */
export function filterCommands(all: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: [number, number, Command][] = [];
  all.forEach((c, i) => {
    const t = c.title.toLowerCase();
    const k = `${t} ${c.group.toLowerCase()} ${c.keywords ?? ""}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      const ti = t.indexOf(w);
      if (ti >= 0) score += matchCost(t, ti);
      else if (k.includes(w)) score += 10;
      else return;
    }
    scored.push([score, i, c]);
  });
  return scored
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .slice(0, MAX_RESULTS)
    .map((s) => s[2]);
}

export interface PaletteSection {
  label: string;
  items: Command[];
}

export interface PaletteView {
  /** The first match, shown as a card with what it will do; null while the query is empty. */
  best: Command | null;
  sections: PaletteSection[];
  /** Every command in the order the arrow keys walk: best first, then the sections top to bottom. */
  flat: Command[];
}

/** Moves the id of a command to the front of the recent list: no repeats, newest first, at most MAX_RECENT_COMMANDS. */
export const rememberCommand = (recent: string[], id: string): string[] => [id, ...recent.filter((r) => r !== id)].slice(0, MAX_RECENT_COMMANDS);

/** What the palette shows. Empty query: Recent (commands run before, else the defaults). Otherwise: the best match, then the rest grouped by kind. */
export function paletteView(all: Command[], query: string, recent: string[]): PaletteView {
  if (!query.trim()) {
    const known = (ids: string[]) => ids.map((id) => all.find((c) => c.id === id)).filter((c): c is Command => !!c);
    const rec = known(recent).length ? known(recent) : known(DEFAULT_RECENT);
    const sections = [{ label: "Recent", items: rec }].filter((s) => s.items.length);
    return { best: null, sections, flat: sections.flatMap((s) => s.items) };
  }
  const hits = filterCommands(all, query);
  const [best, ...rest] = hits;
  const sections: PaletteSection[] = [];
  for (const c of rest) {
    const section = sections.find((s) => s.label === c.group);
    if (section) section.items.push(c);
    else sections.push({ label: c.group, items: [c] });
  }
  // Arrow keys walk the sections as drawn, so the flat order is the grouped one.
  return { best: best ?? null, sections, flat: [...(best ? [best] : []), ...sections.flatMap((s) => s.items)] };
}
