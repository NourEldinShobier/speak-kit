import { TEMPLATE_IDS, TEMPLATES, type CustomStyle, type Term } from "@speakkit/dictation";

const KNOWN: Record<string, string> = {
  code: "Visual Studio Code",
  cursor: "Cursor",
  windowsterminal: "Windows Terminal",
  powershell: "PowerShell",
  pwsh: "PowerShell",
  cmd: "Command Prompt",
  slack: "Slack",
  teams: "Teams",
  discord: "Discord",
  outlook: "Outlook",
  chrome: "Chrome",
  msedge: "Edge",
  firefox: "Firefox",
  notepad: "Notepad",
  winword: "Word",
  terminal: "Terminal",
  iterm2: "iTerm",
  mail: "Mail",
  messages: "Messages",
  safari: "Safari",
};

/** A program name as the person knows it: "windowsterminal" is Windows Terminal. */
export const appLabel = (key: string): string => KNOWN[key] ?? (key ? key[0]!.toUpperCase() + key.slice(1) : key);

/** Programs offered when adding an app, so the person need not know file names. */
export const SUGGESTED_APPS = ["code", "cursor", "windowsterminal", "powershell", "slack", "teams", "discord", "outlook", "chrome", "notepad", "terminal", "mail"] as const;

export const WRITER = "OpenAI gpt-4o-mini";
export const LOCAL_WRITER = "Gemma 4 on this computer";
/** The writer a setting names, as the page calls it. */
export const writerName = (writer: "openai" | "local"): string => (writer === "local" ? LOCAL_WRITER : WRITER);

/** The picker's entries for a writing style: its name and the one line that says where it fits. The built-in styles come first, then the person's own, marked as theirs. */
export const styleOptions = (custom: readonly CustomStyle[]) => [
  ...TEMPLATE_IDS.map((id) => ({ value: id, label: `${TEMPLATES[id].name}: ${TEMPLATES[id].line}` })),
  ...custom.map((c) => ({ value: c.id, label: `${c.name}${c.line ? `: ${c.line}` : ""} (your style)` })),
];

export const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** "Heard as: cooper netties, kuber nettys", or nothing for a word with no sounds-like. */
export const heardAs = (t: Term): string => (t.soundsLike.length ? `Heard as: ${t.soundsLike.join(", ")}` : "");
