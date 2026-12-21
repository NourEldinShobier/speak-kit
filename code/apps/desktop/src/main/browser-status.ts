import { compareVersions } from "./extension-folder";

export type BrowserUpdateState = "up-to-date" | "updating" | "needs-click" | "not-installed";
export interface BrowserStatus {
  /** A detected browser's id, or OTHER_BROWSER for an extension that cannot be tied to one of them. */
  id: string;
  state: BrowserUpdateState;
  /** needs-click: the one step to take; absent otherwise. */
  step?: "load-folder" | "reload-extension";
}

/** The row for a connected extension whose browser reports no usable name (Brave, Comet and others call themselves "Chromium"): shown as "Another browser". */
export const OTHER_BROWSER = "other";

/** Window in which an older extension that is still connected counts as "updating": it reloads itself at its next health check once idle. */
export const UPDATING_MS = 2 * 60_000;
/** A browser whose extension has not called for this long no longer counts as installed: it was removed or turned off, and its last version says nothing about now. */
export const GONE_MS = 30 * 24 * 3600_000;

type Client = { version: string; lastSeenMs: number };
const GENERIC = /^(chromium)?$/;

/**
 * One row per detected browser. A browser is matched to the extension that reports its name (`reported` is the name the browser calls itself,
 * lower case). An extension that reports no name, or only "Chromium", cannot be told apart: it gets one extra row (OTHER_BROWSER) and never
 * marks a named browser as up to date. Older than the bundled build: "updating" for a while after the app replaced the folder, then
 * "needs-click" (reload on the extensions page). Never connected: "not-installed".
 */
export function browserStatuses(o: {
  browsers: { id: string; name: string }[];
  clients: Record<string, Client> | undefined;
  bundled: string | null;
  now: number;
  folderUpdatedMs: number | null;
}): BrowserStatus[] {
  const clients = Object.entries(o.clients ?? {})
    .map(([k, v]) => [k.trim().toLowerCase(), v] as const)
    .filter(([, v]) => o.now - v.lastSeenMs <= GONE_MS);
  const named = (name: string) => {
    const n = name.toLowerCase();
    return clients.filter(([k]) => !GENERIC.test(k) && (k.includes(n) || n.includes(k))).map(([, v]) => v);
  };
  const stateOf = (v: Client): Omit<BrowserStatus, "id"> => {
    if (!o.bundled || compareVersions(v.version, o.bundled) >= 0) return { state: "up-to-date" };
    const recent = o.folderUpdatedMs !== null && o.now - o.folderUpdatedMs < UPDATING_MS;
    return recent ? { state: "updating" } : { state: "needs-click", step: "reload-extension" };
  };
  const oldest = (vs: Client[]) => vs.reduce((a, b) => (compareVersions(b.version, a.version) < 0 ? b : a));
  const rows = o.browsers.map(({ id, name }): BrowserStatus => {
    const hits = named(name);
    return hits.length ? { id, ...stateOf(oldest(hits)) } : { id, state: "not-installed" };
  });
  const matched = new Set(o.browsers.flatMap(({ name }) => named(name)));
  const rest = clients.map(([, v]) => v).filter((v) => !matched.has(v));
  if (!rest.length) return rows;
  // A browser already reports in under its own name: the nameless calls are that browser's earlier reports, not another browser.
  if (rows.some((r) => r.state !== "not-installed")) return rows;
  // One detected browser: the nameless extension can only be in that one.
  if (rows.length === 1) return [{ id: rows[0]!.id, ...stateOf(oldest(rest)) }];
  return [...rows, { id: OTHER_BROWSER, ...stateOf(oldest(rest)) }];
}
