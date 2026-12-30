import { FILLER_LANGUAGES, FORMATTING_LANGUAGES, MAX_TERMS, MAX_WORD, SYMBOL_LANGUAGES, validateWord, type ImportResult, type Term } from "@speakkit/dictation";
import { activeLocale, at, listSep, type StringKey } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import type { Cleanup } from "../../../shared/dictation/settings";
import { languageName } from "../../speech-text";

const names = (codes: readonly string[]) => codes.map(languageName).join(listSep(activeLocale()));

export interface Draft {
  word: string;
  soundsLike: string;
  /** The program file name the entry is limited to; empty for every program. */
  app?: string;
}

export interface DraftCheck {
  /** Add stays disabled. */
  blocked: boolean;
  /** The line under the field, when there is something to say. */
  message?: string;
  /** The length counter shows in red. */
  counter?: { length: number; max: number; over: boolean };
  /** A duplicate: the entry it collides with, for "Show entry". */
  existing?: Term;
}

const sounds = (raw: string): string[] =>
  raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
export const parseSounds = sounds;

/** What the add-word dialog says about what is typed so far. */
export function checkDraft(terms: readonly Term[], draft: Draft, editingId?: string): DraftCheck {
  const word = draft.word.trim();
  const length = [...word].length;
  const counter = { length, max: MAX_WORD, over: length > MAX_WORD };
  if (!word) return { blocked: true };
  const app = draft.app?.trim() ?? "";
  if (/[\s\\/]/.test(app)) return { blocked: true, counter, message: "Use the program file name, such as code.exe." };
  const error = validateWord(terms, word, { ignoreId: editingId, app });
  if (error === "too-long") return { blocked: true, counter, message: `Words and names can be up to ${MAX_WORD} characters. This one is ${length}.` };
  if (error === "duplicate") {
    const existing = savedTerms(terms).find((t) => t.id !== editingId && t.word.toLowerCase() === word.toLowerCase() && (t.app ?? "") === app.toLowerCase().replace(/\.exe$/, ""));
    return { blocked: true, ...(existing && { existing }), message: `"${existing?.word ?? word}" is already in the list.` };
  }
  if (!editingId && terms.length >= MAX_TERMS) return { blocked: true, message: `The list is full: ${MAX_TERMS} words. Remove one to add another.` };
  return { blocked: false, counter };
}

/** The entries the person keeps; a suggestion is not one yet. */
export const savedTerms = (terms: readonly Term[]): Term[] => terms.filter((t) => !t.suggested);

/** Fixes that were learned and wait for "Use" or "Dismiss". */
export const suggestedTerms = (terms: readonly Term[]): Term[] => terms.filter((t) => t.suggested);

export interface CleanupRow {
  key: keyof Cleanup;
  label: string;
  description: string;
  /** Which languages the rule has a table for. */
  scope?: string;
  /** The rule has nothing for the dictation language: the switch is off and says why. */
  unavailable?: string;
}

/** The clean-up switches for the dictation language. Filler removal, spoken symbols and spoken formatting are language rules; the rest apply to every language. */
export function cleanupRows(language: string): CleanupRow[] {
  const lang = language === "auto" ? "en" : language;
  const scoped = (list: readonly string[]): { scope: string; unavailable?: string } => ({
    scope: list.length === 1 ? at("cu.only", { names: names(list) }) : names(list),
    ...(!list.includes(lang) && { unavailable: at("cu.na", { name: languageName(lang) }) }),
  });
  return [
    { key: "fillers", label: at("cu.fillers"), description: at("cu.fillersSub"), ...scoped(FILLER_LANGUAGES) },
    { key: "spokenSymbols", label: at("cu.symbols"), description: at("cu.symbolsSub"), ...scoped(SYMBOL_LANGUAGES) },
    { key: "spokenFormatting", label: at("cu.format"), description: at("cu.formatSub"), ...scoped(FORMATTING_LANGUAGES) },
    { key: "autoCapitalize", label: at("cu.caps"), description: at("cu.capsSub") },
    { key: "stripFinalStop", label: at("cu.stop"), description: at("cu.stopSub") },
    { key: "trailingSpace", label: at("cu.space"), description: at("cu.spaceSub") },
  ];
}

export interface ImportView {
  title: string;
  body: string[];
  skipped: { line: string; why: string }[];
  failed: boolean;
}

const WHY: Record<ImportResult["skipped"][number]["reason"], StringKey> = { duplicate: "vp.whyDuplicate", "too-long": "vp.whyLong", invalid: "vp.whyInvalid", full: "vp.whyFull" };

type Say = (key: StringKey, params?: Record<string, string | number>) => string;

/** The wording of the import result dialog, through the person's translator. */
export function importView(r: ImportResult, name: string, t: Say): ImportView {
  if (r.error === "unreadable") return { title: t("vp.impFailTitle"), body: [t("vp.impUnreadable", { name })], skipped: [], failed: true };
  if (r.error === "newer") return { title: t("vp.impFailTitle"), body: [t("vp.impNewer", { name })], skipped: [], failed: true };
  const body = [t("vp.impAdded", { n: r.added })];
  if (r.duplicates) body.push(t("vp.impDup", { n: r.duplicates }));
  if (r.tooLong) body.push(t("vp.impLong", { n: r.tooLong }));
  return { title: t("vp.impDone"), body, skipped: r.skipped.map((s) => ({ line: s.line, why: t(WHY[s.reason]) })), failed: false };
}
