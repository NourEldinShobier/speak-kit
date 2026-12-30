import path from "node:path";
import { pathToFileURL } from "node:url";

const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/** The Vite dev server's origin from SPEAKKIT_DEV_URL, or undefined unless it is plain http on this machine. */
export function parseDevUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" && LOOPBACK.has(u.hostname) && u.port ? u.origin : undefined;
  } catch {
    return undefined;
  }
}

/** A user-visible name for the dev copy: the shipped name plus " (Dev)", once. */
export const devTitle = (title: string): string => (title.endsWith(" (Dev)") ? title : `${title} (Dev)`);

/** Where a window loads `name` (for example "hud.html") from: the dev server when one is set, else the built file. */
export function pageUrl(name: string, devUrl: string | undefined, builtDir: string): string {
  return devUrl ? `${devUrl}/${name}` : pathToFileURL(path.join(builtDir, name)).href;
}
