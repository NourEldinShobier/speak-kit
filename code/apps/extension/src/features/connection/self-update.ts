/** What the extension does when the app reports a newer build of it on disk. */
export type UpdateDecision = "none" | "wait" | "reload" | "gave-up";

const parts = (v: string) => v.split(".").map((n) => Number.parseInt(n, 10) || 0);
/** Negative when a is older than b. */
export function compareVersions(a: string, b: string): number {
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

const VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;
/** Where the worker keeps the last reload it started (chrome.storage.local). */
export const RELOAD_KEY = "speakkit.reloadAttempt";
type Attempt = { version: string; at: number } | undefined;

/** The app has a newer build of this extension on disk, a reload for exactly that build was already done, and this extension still runs the old one: the update did not take. */
export const gaveUp = (running: string, disk: string | undefined, last: Attempt): boolean =>
  !!disk && VERSION.test(disk) && compareVersions(disk, running) > 0 && last?.version === disk;
/** Shortest time between two self-reloads. */
export const MIN_GAP_MS = 10 * 60_000;

export interface SelfUpdateDeps {
  running: string;
  /** What the app keeps on disk; absent when it keeps none. */
  disk: string | undefined;
  /** Reading aloud, a voice chat or an open compose box. */
  busy(): Promise<boolean>;
  /** The last reload this extension started: the version it was for and when. */
  attempted(): Promise<Attempt>;
  remember(a: { version: string; at: number }): Promise<void>;
  now?: () => number;
  reload(): void;
}

/** Reloads once per disk version, only when the disk build is newer and nothing is in progress; "wait" means try again at the next health check. A newer extension than the app keeps running. */
export async function selfUpdate(d: SelfUpdateDeps): Promise<UpdateDecision> {
  if (!d.disk || !VERSION.test(d.disk) || compareVersions(d.disk, d.running) <= 0) return "none"; // the answer comes from a local port: a malformed version is ignored
  const last = await d.attempted();
  const now = (d.now ?? Date.now)();
  if (gaveUp(d.running, d.disk, last)) return "gave-up"; // reloaded already and still not running it: no loop, the UI shows a plain message
  if (last && now - last.at < MIN_GAP_MS) return "wait"; // a port that keeps answering with new versions cannot make the extension reload in a loop
  if (await d.busy()) return "wait";
  await d.remember({ version: d.disk, at: now });
  d.reload();
  return "reload";
}
