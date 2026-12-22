import type { IconName } from "@speakkit/ui";
import type { Page, SettingsSub } from "../shared/ipc";

export type MenuPage = Exclude<Page, "settings">;

export interface MenuItemDef {
  page: MenuPage;
  label: string;
  icon: IconName;
  /** One line under the title of the page, also shown by the placeholder until the page is built. */
  lead: string;
  keywords: string;
  /** A tab of another page: the palette lists it, the sidebar does not and highlights that page instead. */
  under?: MenuPage;
}

/** The app menu, top to bottom. */
export const MENU: { group: string; items: MenuItemDef[] }[] = [
  {
    group: "Read",
    items: [
      { page: "library", label: "Library", icon: "book", lead: "Everything you saved to read later.", keywords: "readings saved articles" },
      { page: "voices", label: "Voices", icon: "microphone", lead: "Pick a voice and hear it.", keywords: "preview speaker pronunciation read as" },
      { page: "voice-chat", label: "Voice chat", icon: "message", lead: "Talk to an assistant out loud.", keywords: "talk conversation openai", under: "voices" },
    ],
  },
  {
    group: "Dictation",
    items: [
      { page: "dictation", label: "Dictation", icon: "keyboard", lead: "Speak and the text appears where you type.", keywords: "hotkey speech to text speech model download" },
      { page: "modes", label: "Apps", icon: "app-window", lead: "How dictated text is cleaned up for each app.", keywords: "style rewrite writer local offline gemma openai" },
      { page: "vocabulary", label: "Vocabulary", icon: "sparkles", lead: "Words Speak Kit should spell your way.", keywords: "words heard as suggested learned" },
      { page: "history", label: "History", icon: "history", lead: "What you dictated recently.", keywords: "transcripts past" },
    ],
  },
];

export interface SettingsItemDef {
  id: SettingsSub;
  label: string;
  icon: IconName;
  lead: string;
  keywords: string;
}

/** The Settings sidebar, top to bottom. */
export const SETTINGS_NAV: { group: string; items: SettingsItemDef[] }[] = [
  {
    // One unlabelled group. Accessibility lives on Shortcuts, Storage on Privacy and storage, What is new on About.
    group: "",
    items: [
      { id: "general", label: "General", icon: "settings", lead: "Startup, language and comfort.", keywords: "launch login language setup" },
      { id: "shortcuts", label: "Shortcuts", icon: "keyboard", lead: "Global keys and in-app keys.", keywords: "global keys hotkey record ctrl alt keyboard accessibility contrast screen reader" },
      { id: "privacy", label: "Privacy and storage", icon: "shield", lead: "What stays on this computer.", keywords: "data local permissions storage models disk" },
      { id: "browser", label: "Browser", icon: "world", lead: "Pair the browser extension.", keywords: "integration token pair extension chrome" },
      { id: "about", label: "About", icon: "info-circle", lead: "Speak Kit reads text out loud on your own computer.", keywords: "version update release notes changelog what is new" },
    ],
  },
];

const ALL_MENU = MENU.flatMap((g) => g.items);
const ALL_SETTINGS = SETTINGS_NAV.flatMap((g) => g.items);
export const menuItem = (page: MenuPage): MenuItemDef => ALL_MENU.find((i) => i.page === page)!;
export const settingsItem = (id: SettingsSub): SettingsItemDef => ALL_SETTINGS.find((i) => i.id === id)!;

/** The sidebar row to highlight for a page. */
export const sidebarPage = (page: MenuPage): MenuPage => menuItem(page).under ?? page;

/** The Settings rows whose label or keywords contain every word typed; groups left empty are dropped. */
export function filterSettingsNav(q: string): typeof SETTINGS_NAV {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return SETTINGS_NAV;
  return SETTINGS_NAV.map((g) => ({
    group: g.group,
    items: g.items.filter((i) => words.every((w) => `${i.label} ${i.keywords}`.toLowerCase().includes(w))),
  })).filter((g) => g.items.length > 0);
}
