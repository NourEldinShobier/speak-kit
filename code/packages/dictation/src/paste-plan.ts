import type { InsertMode, Settings } from "./settings";

/** The foreground window at one moment. `id` changes whenever the focused window does. */
export interface Target {
  id: string;
  /** Executable name, for example "WindowsTerminal.exe". */
  exe: string;
  /** Friendly name of the program, when the system has one. */
  name?: string;
  elevated: boolean;
  passwordField: boolean;
  /** Host name of the page in front when the program is a browser that reports it. */
  site?: string;
  /** Language code of the keyboard layout of the window ("de", "en"), when the system can tell. */
  layout?: string;
}

export type CopyReason = "setting" | "elevated" | "focus-changed" | "interrupted" | "no-target" | "manual";

/** Which way the text goes in. The keys, waits and clipboard restore of a paste belong to the operating system layer, which knows the program (terminals, remote desktop). */
export type PastePlan = { method: "paste"; keep?: true } | { method: "type" } | { method: "copy"; reason: CopyReason } | { method: "refuse"; reason: "password-field" };

export interface PlanInput {
  /** Foreground window when the key was pressed. */
  target: Target | undefined;
  /** Foreground window now; absent when it could not be read. */
  current: Target | undefined;
  settings: Pick<Settings, "insertMode" | "appModes"> & Partial<Pick<Settings, "keepOnClipboard">>;
  /** The recording stopped early (microphone lost), so the text may be partial. */
  interrupted: boolean;
}

// macOS names a program by bundle id (or its name); the app's per-app rules are keyed by the Windows-style short name the person picks.
const MAC_KEYS: Readonly<Record<string, string>> = {
  "com.apple.terminal": "terminal",
  "com.googlecode.iterm2": "iterm2",
  "com.microsoft.word": "winword",
  "microsoft word": "winword",
  "com.microsoft.vscode": "code",
  "visual studio code": "code",
  "com.todesktop.230313mzl4w4u92": "cursor",
  "com.microsoft.outlook": "outlook",
  "com.microsoft.teams2": "teams",
  "com.tinyspeck.slackmacgap": "slack",
  "com.hnc.discord": "discord",
  "com.google.chrome": "chrome",
  "com.microsoft.edgemac": "msedge",
  "org.mozilla.firefox": "firefox",
  "com.apple.safari": "safari",
  "com.apple.mail": "mail",
  "com.apple.mobilesms": "messages",
};

export const exeKey = (exe: string): string => {
  const k = exe.toLowerCase().replace(/\.exe$/, "");
  return MAC_KEYS[k] ?? k;
};

function byMode(mode: InsertMode, keep: boolean): PastePlan {
  if (mode === "copy") return { method: "copy", reason: "setting" };
  if (mode === "type") return { method: "type" };
  return keep ? { method: "paste", keep: true } : { method: "paste" };
}

/** How to get the text into the window the user was in. Pure: the same window and settings always give the same plan. */
export function planPaste(input: PlanInput): PastePlan {
  const { target, current, settings, interrupted } = input;
  const now = current ?? target;
  if (!now || !target) return { method: "copy", reason: "no-target" };
  if (now.passwordField) return { method: "refuse", reason: "password-field" };
  if (interrupted) return { method: "copy", reason: "interrupted" };
  if (now.id !== target.id) return { method: "copy", reason: "focus-changed" };
  if (now.elevated) return { method: "copy", reason: "elevated" };
  return byMode(settings.appModes[exeKey(now.exe)] ?? settings.insertMode, settings.keepOnClipboard === true);
}
