import { DEFAULT_TONE, normalizeSite, TONES, type Tone } from "@speakkit/dictation";

export { DEFAULT_TONE, TONES, type Tone };
export type AppKind = "app" | "site";
export type AppTones = Readonly<Record<string, Tone>>;

/** Programs offered in the add dialog; the person can type any other program name. */
export const SUGGESTED = ["slack", "outlook", "teams", "discord", "code", "cursor", "chrome", "notepad", "winword", "windowsterminal"] as const;

const NAMES: Record<string, string> = { code: "VS Code", windowsterminal: "Windows Terminal", winword: "Word", powershell: "PowerShell", chrome: "Chrome", msedge: "Edge", firefox: "Firefox" };

/** A key with a dot is a site host; anything else is a program name. */
export const kindOf = (key: string): AppKind => (key.includes(".") ? "site" : "app");

export function labelOf(key: string): string {
  if (kindOf(key) === "site") return key;
  return NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export interface AppRow {
  key: string;
  name: string;
  kind: AppKind;
  tone: Tone;
}

/** Programs the person dictated in, newest dictation per program, read from the history. */
export type Seen = Readonly<Record<string, { at: number; name?: string | undefined }>>;
/** When a program was removed from the list; it returns only after a newer dictation in it. */
export type Hidden = Readonly<Record<string, number>>;

const exeKey = (exe: string) => exe.trim().toLowerCase().replace(/\.exe$/, "");

export function seenOf(items: readonly { app?: string | undefined; appName?: string | undefined; at: number }[]): Seen {
  const out: Record<string, { at: number; name?: string | undefined }> = {};
  for (const i of items) {
    const key = i.app ? exeKey(i.app) : "";
    if (key && !key.includes(".") && (out[key]?.at ?? -1) < i.at) out[key] = { at: i.at, name: i.appName };
  }
  return out;
}

/** Rows in name order, so a change of tone never moves a row: the apps with a tone, plus the ones dictated in and not removed since. */
export function rowsOf(tones: AppTones, seen: Seen = {}, hidden: Hidden = {}): AppRow[] {
  const keys = new Set([...Object.keys(tones), ...Object.keys(seen).filter((k) => (seen[k]?.at ?? 0) > (hidden[k] ?? -1))]);
  return [...keys]
    .map((key) => ({ key, name: tones[key] || !seen[key]?.name ? labelOf(key) : seen[key]!.name!, kind: kindOf(key), tone: tones[key] ?? DEFAULT_TONE }))
    .sort((x, y) => x.name.localeCompare(y.name));
}

export type KeyResult = { ok: true; key: string } | { ok: false; error: "empty" | "bad-site" | "exists" };

/** The map key for what the person typed or picked: a program name without .exe, or a site host. */
export function keyFor(kind: AppKind, input: string, tones: AppTones): KeyResult {
  const key = kind === "site" ? normalizeSite(input) : input.trim().toLowerCase().replace(/\.exe$/, "");
  if (!key) return { ok: false, error: kind === "site" && input.trim() ? "bad-site" : "empty" };
  if (kind === "site" && !key.includes(".")) return { ok: false, error: "bad-site" };
  if (kind === "app" && key.includes(".")) return { ok: false, error: "empty" };
  return key in tones ? { ok: false, error: "exists" } : { ok: true, key };
}

export const withTone = (tones: AppTones, key: string, tone: Tone): Record<string, Tone> => ({ ...tones, [key]: tone });
export const without = (tones: AppTones, key: string): Record<string, Tone> => Object.fromEntries(Object.entries(tones).filter(([k]) => k !== key));
