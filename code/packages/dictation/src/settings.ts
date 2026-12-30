import type { Mode as WritingMode } from "./modes/modes";
import type { CustomStyle } from "./modes/templates";
import type { Term } from "./vocabulary/terms";

export type Retention = "off" | "24h" | "7d" | "30d" | "forever";
export type InsertMode = "paste" | "type" | "copy";
export type Mode = "hold" | "hold-only" | "toggle" | "double-tap" | "tap-or-hold";
/** `matchCase`: only the exact capitals match; without it capital letters are ignored. */
export type Replacement = { from: string; to: string; matchCase?: boolean | undefined };

export interface Settings {
  /** Key id as the hotkey source reports it, for example "ControlRight". A single key; a modifier is fine. */
  hotkey: string;
  /** Cancels a toggled recording. */
  cancelKey: string;
  /**
   * "hold": hold to talk, double-tap to lock. "hold-only": hold to talk. "toggle": press to start, press again to finish.
   * "double-tap": only a double-tap starts a (locked) recording. "tap-or-hold": a long hold dictates until release, a short tap toggles.
   */
  mode: Mode;
  /** How a learned mouse button ("logi:" shortcut) behaves: "toggle" click to start, click again to stop; "hold" talk while held. Keys follow `mode`. */
  mouseMode: "toggle" | "hold";
  /** Types the last dictation again; "" is unset. Handled by the app, which owns the key hook. */
  pasteLastKey: string;
  /** A second shortcut that dictates in `secondLanguage`; "" is unset. */
  secondKey: string;
  secondLanguage: string;
  /** Press Enter after a new dictation was inserted. */
  pressEnter: boolean;
  /** "auto", "keyboard" (the language of the keyboard layout in the window in front) or a language code such as "en", "de", "ar". */
  language: string;
  /** Other audio is being ducked, so the recorder must not capture the moments before the press. */
  duck: boolean;
  /** Before decoding, drops the middle of long pauses (speeds up slow computers; falls back to the whole recording when nothing is heard). */
  skipPauses: boolean;
  /** The microphone stays open between recordings, which gives pre-roll; off means it is released when idle. */
  keepReady: boolean;
  /** Paste leaves the dictated text on the clipboard instead of putting the old content back. */
  keepOnClipboard: boolean;
  insertMode: InsertMode;
  /** Insert mode per program, keyed by executable name such as "putty". */
  appModes: Record<string, InsertMode>;
  fillers: boolean;
  spokenSymbols: boolean;
  spokenFormatting: boolean;
  autoCapitalize: boolean;
  trailingSpace: boolean;
  /** Drop a single full stop at the very end of the dictation. */
  stripFinalStop: boolean;
  retention: Retention;
  /** Shared words and names with how they are heard, their options and the fixes the person made; every mode sees them. */
  terms: Term[];
  /** Send the words to the speech model as a prompt, within a character budget. */
  prompt: boolean;
  modes: WritingMode[];
  rewrite: { enabled: boolean };
  /** The style for apps that are in no mode, or "off" to leave their text as said. A mode with its own rewrite choice ignores it. */
  rewriteDefault: string;
  /** Tone per program (name without .exe) or site host; applies to apps in no mode. */
  appTones: Record<string, string>;
  /** The rewrite styles the person wrote, next to the built-in ones. */
  styles: CustomStyle[];
  /** Adds a space before the text when the character before the caret is a letter, digit or closing punctuation. */
  smartSpacing: boolean;
  /** Keep the audio of each dictation next to its history entry (needs an audio store). */
  keepRecordings: boolean;
}

export const defaultSettings: Readonly<Settings> = {
  hotkey: "ControlRight",
  cancelKey: "Escape",
  mode: "hold",
  mouseMode: "toggle",
  pasteLastKey: "",
  secondKey: "",
  secondLanguage: "",
  pressEnter: false,
  language: "auto",
  duck: false,
  skipPauses: false,
  keepReady: false,
  keepOnClipboard: false,
  insertMode: "paste",
  appModes: {},
  fillers: true,
  spokenSymbols: true,
  spokenFormatting: true,
  autoCapitalize: true,
  trailingSpace: true,
  stripFinalStop: false,
  retention: "7d",
  terms: [],
  prompt: true,
  modes: [],
  rewrite: { enabled: false },
  rewriteDefault: "off",
  appTones: {},
  styles: [],
  smartSpacing: false,
  keepRecordings: false,
};
