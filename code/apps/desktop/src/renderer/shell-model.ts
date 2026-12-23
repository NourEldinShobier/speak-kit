import type { Dispatch } from "react";
import { PAGES, type DictationTab, type Page, type SettingsSub } from "../shared/ipc";
import { requestDictationTab } from "./dictation-tab";
import type { ExportOpen } from "./features/export";
import { requestVoicesTab } from "./voices-tab";

export interface Loc {
  page: Page;
  /** What the page shows instead of its list. Only Meetings uses it: a meeting, or the running recording. */
  view?: string | undefined;
  /** The reading open on the library page: a place of its own, so Back closes it. */
  doc?: OpenDoc | undefined;
}

/** A reading open in the reader, shown inside the library page. */
export interface OpenDoc {
  id: string;
  autoplay: boolean;
}

/** Navigation history plus the overlays of the signed-in window. */
export interface ShellState {
  hist: Loc[];
  at: number;
  /** The wide window's menu: full (true) or the icon rail. Remembered across restarts. */
  side: boolean;
  /** The narrow window's full menu, open over the panel. */
  sheet: boolean;
  palette: boolean;
  quit: boolean;
  /** A dictation was recording when the quit dialog opened. */
  quitRecording: boolean;
  exporting: ExportOpen | null;
}

export type ShellAction =
  | { type: "go"; page: Page; view?: string | undefined }
  /** A view that no longer exists: `to`, or the page's list, takes its place in the whole history. */
  | { type: "swap-view"; from: string; to?: string | undefined }
  | { type: "back" }
  | { type: "forward" }
  | { type: "toggle-side" }
  | { type: "sheet"; open: boolean }
  | { type: "palette"; open: boolean }
  | { type: "toggle-palette" }
  | { type: "quit"; open: boolean; recording?: boolean }
  | { type: "export"; open: ExportOpen | null }
  | { type: "open-doc"; doc: OpenDoc | null };

export interface NavRequest {
  page: string;
  sub?: SettingsSub | undefined;
  tab?: DictationTab | undefined;
}

// Old links and events still ask for a Settings section: each one opens the page that took its content.
const FROM_SETTINGS: Record<SettingsSub, Page> = {
  general: "general",
  shortcuts: "shortcuts",
  accessibility: "shortcuts",
  storage: "privacy",
  privacy: "privacy",
  browser: "browser",
  whatsnew: "general",
  about: "general",
};

/** Where a navigation request leads: the old Engines page is the Models tab of Dictation, a Settings section is its own page now, and a page this version does not have opens Library. */
export function resolveNav(e: NavRequest): { page: Page; tab?: DictationTab } {
  if (e.page === "engines") return { page: "dictation", tab: "models" };
  if (e.page === "settings") return { page: (e.sub && FROM_SETTINGS[e.sub]) || "general" };
  if (!(PAGES as readonly string[]).includes(e.page)) return { page: "library" };
  return { page: e.page as Page, ...(e.tab && { tab: e.tab }) };
}

/** Goes where the request leads, asking Dictation for the tab first. */
export function navigate(dispatch: Dispatch<ShellAction>, e: NavRequest): void {
  const t = resolveNav(e);
  if (t.tab) requestDictationTab(t.tab);
  if (t.page === "voices" || t.page === "voice-chat") requestVoicesTab(t.page === "voice-chat" ? "chat" : "voices");
  dispatch({ type: "go", page: t.page });
}

export const MENU_STORE = "speakkit.menu";

/** Whether the wide menu starts full. The menu is never hidden, so anything else saved ("rail", an old "hidden") is the rail. */
export const menuStartsFull = (saved: string | null): boolean => saved === null || saved === "full";

export const initShell = (): ShellState => ({
  hist: [{ page: "home" }],
  at: 0,
  side: true,
  sheet: false,
  palette: false,
  quit: false,
  quitRecording: false,
  exporting: null,
});

export const currentLoc = (s: ShellState): Loc => s.hist[s.at]!;

const moveTo = (s: ShellState, at: number, hist: Loc[]): ShellState => ({ ...s, hist, at, sheet: false });

/** Back or forward to a reading shows it without starting to read aloud again. */
function revisit(s: ShellState, at: number): ShellState {
  const l = s.hist[at]!;
  return moveTo(s, at, l.doc?.autoplay ? s.hist.map((x, i) => (i === at ? { ...x, doc: { ...l.doc!, autoplay: false } } : x)) : s.hist);
}

const sameLoc = (a: Loc, b: Loc) => a.page === b.page && a.view === b.view && a.doc?.id === b.doc?.id;

function go(s: ShellState, to: Loc): ShellState {
  if (sameLoc(currentLoc(s), to)) return s;
  return moveTo(s, s.at + 1, [...s.hist.slice(0, s.at + 1), to]);
}

/** Replaces a view everywhere and drops the repeats that leaves, so Back never stops at a place that is gone. */
function swapView(s: ShellState, from: string, to: string | undefined): ShellState {
  const hist: Loc[] = [];
  let at = 0;
  s.hist.forEach((l, i) => {
    const next: Loc = l.view === from ? { page: l.page, ...(to && { view: to }) } : l;
    const last = hist.at(-1);
    if (!last || !sameLoc(last, next)) hist.push(next);
    if (i === s.at) at = hist.length - 1;
  });
  return { ...s, hist, at };
}

type NavAction = Extract<ShellAction, { type: "go" | "swap-view" | "back" | "forward" | "open-doc" }>;

/** The actions that only set a flag or a value; navigation is in `shellReducer`. */
function flagReducer(s: ShellState, a: Exclude<ShellAction, NavAction>): ShellState {
  switch (a.type) {
    case "toggle-side":
      return { ...s, side: !s.side };
    case "sheet":
      return { ...s, sheet: a.open };
    case "palette":
      return { ...s, palette: a.open, sheet: false };
    case "toggle-palette":
      return { ...s, palette: !s.palette, sheet: false };
    case "quit":
      return { ...s, quit: a.open, quitRecording: a.open && !!a.recording };
    case "export":
      return { ...s, exporting: a.open };
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
}

export function shellReducer(s: ShellState, a: ShellAction): ShellState {
  switch (a.type) {
    case "go":
      return go(s, { page: a.page, ...(a.view && { view: a.view }) });
    case "swap-view":
      return swapView(s, a.from, a.to);
    case "open-doc":
      return go(s, { page: "library", ...(a.doc && { doc: a.doc }) });
    case "back":
      return s.at > 0 ? revisit(s, s.at - 1) : s;
    case "forward":
      return s.at < s.hist.length - 1 ? revisit(s, s.at + 1) : s;
    default:
      return flagReducer(s, a);
  }
}
