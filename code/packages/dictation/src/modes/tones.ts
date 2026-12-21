import { exeKey } from "../paste-plan";
import { DEFAULT_MODE_ID, normalizeSite, reportsPages, siteMatches, type Mode } from "./modes";
import type { TemplateId } from "./templates";

export const TONES = ["casual", "neutral", "formal"] as const;
export type Tone = (typeof TONES)[number];
/** The tone of an app or site that has none, which is the plain Tidy style. */
export const DEFAULT_TONE: Tone = "neutral";

const TEMPLATE_OF: Record<Tone, TemplateId> = { casual: "message", neutral: "tidy", formal: "formal" };
export const toneTemplate = (tone: Tone): TemplateId => TEMPLATE_OF[tone];

/** Keys of `appTones` are a program name without .exe or a site host. */
/** The tone chosen for the program in front, or for the page in it (the longest matching site wins); undefined when none was chosen. */
export function toneFor(appTones: Readonly<Record<string, Tone>>, exe: string | undefined, site?: string): Tone | undefined {
  const host = site && reportsPages(exe) ? normalizeSite(site) : "";
  let found: Tone | undefined;
  let longest = 0;
  if (host) for (const [key, tone] of Object.entries(appTones)) if (key.length > longest && key.includes(".") && siteMatches(key, host)) [found, longest] = [tone, key.length];
  return found ?? (exe ? appTones[exeKey(exe)] : undefined);
}

/** Apps in no mode take the writer style that matches their tone, and the rewrite pass runs for them; a mode keeps its own choice. */
export function withAppTone(mode: Mode, appTones: Readonly<Record<string, Tone>>, exe: string | undefined, site?: string): Mode {
  if (mode.id !== DEFAULT_MODE_ID) return mode;
  const tone = toneFor(appTones, exe, site);
  return tone ? { ...mode, rewrite: true, template: toneTemplate(tone) } : mode;
}
