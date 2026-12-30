import { exeKey } from "../paste-plan";
import { DEFAULT_MODE_ID, normalizeSite, reportsPages, siteMatches, type Mode } from "./modes";

/** Keys of `appTones` are a program name without .exe or a site host. Returns the style id chosen for the program in front, or for the page in it (the longest matching site wins). */
export function toneFor(appTones: Readonly<Record<string, string>>, exe: string | undefined, site?: string): string | undefined {
  const host = site && reportsPages(exe) ? normalizeSite(site) : "";
  let found: string | undefined;
  let longest = 0;
  if (host) for (const [key, tone] of Object.entries(appTones)) if (key.length > longest && key.includes(".") && siteMatches(key, host)) [found, longest] = [tone, key.length];
  return found ?? (exe ? appTones[exeKey(exe)] : undefined);
}

/** Apps in no mode take the writer style chosen for them, and the rewrite pass runs for them; a mode keeps its own choice. */
export function withAppTone(mode: Mode, appTones: Readonly<Record<string, string>>, front: { exe: string | undefined; site?: string | undefined }): Mode {
  if (mode.id !== DEFAULT_MODE_ID) return mode;
  const tone = toneFor(appTones, front.exe, front.site);
  return tone ? { ...mode, rewrite: true, template: tone } : mode;
}
