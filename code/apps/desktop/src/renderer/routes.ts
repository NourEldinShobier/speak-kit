import type { IconName } from "@speakkit/ui";
import type { Page } from "../shared/ipc";

export type MenuPage = Page;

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

/** The app menu, top to bottom. The group with no name has no caption; General sits apart at the foot (FOOT). */
export const MENU: { group: string; items: MenuItemDef[] }[] = [
  {
    group: "",
    items: [
      { page: "home", label: "Home", icon: "home", lead: "Where you start.", keywords: "start overview" },
      { page: "meetings", label: "Meetings", icon: "users", lead: "Record a call and get the words.", keywords: "meeting call recording transcript" },
    ],
  },
  {
    group: "Read",
    items: [
      { page: "library", label: "Library", icon: "book", lead: "Everything you saved to read later.", keywords: "readings saved articles" },
      { page: "voices", label: "Voices", icon: "headphones", lead: "Pick a voice and hear it.", keywords: "preview speaker pronunciation read as" },
      { page: "voice-chat", label: "Voice chat", icon: "message", lead: "Talk to an assistant out loud.", keywords: "talk conversation openai google gemini", under: "voices" },
    ],
  },
  {
    group: "Dictation",
    items: [
      { page: "dictation", label: "Dictation", icon: "microphone", lead: "Speak and the text appears where you type.", keywords: "hotkey speech to text speech model download" },
      { page: "vocabulary", label: "Vocabulary", icon: "sparkles", lead: "Words Speak Kit should spell your way.", keywords: "words heard as suggested learned" },
      { page: "history", label: "History", icon: "history", lead: "What you dictated recently.", keywords: "transcripts past" },
    ],
  },
  {
    group: "App",
    items: [
      { page: "shortcuts", label: "Shortcuts", icon: "command", lead: "Global keys and in-app keys.", keywords: "global keys hotkey record ctrl alt keyboard accessibility contrast screen reader" },
      { page: "browser", label: "Browser", icon: "world", lead: "Pair the browser extension.", keywords: "integration token pair extension chrome" },
      { page: "privacy", label: "Privacy", icon: "shield", lead: "What stays on this computer.", keywords: "data local permissions storage models disk" },
    ],
  },
];

export const FOOT: MenuItemDef = {
  page: "general",
  label: "General",
  icon: "adjustments-horizontal",
  lead: "Startup, language and comfort.",
  keywords: "settings launch login language setup version update release notes changelog about what is new",
};

const ALL_MENU = [...MENU.flatMap((g) => g.items), FOOT];
export const allItems = (): MenuItemDef[] => ALL_MENU;
export const menuItem = (page: MenuPage): MenuItemDef => ALL_MENU.find((i) => i.page === page)!;

/** The sidebar row to highlight for a page. */
export const sidebarPage = (page: MenuPage): MenuPage => menuItem(page).under ?? page;
