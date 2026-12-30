import { app } from "electron";
import { access, cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setOnDiskVersion } from "./extension-disk";

const here = path.dirname(fileURLToPath(import.meta.url));
/** The file the extension reads to find this app. The other side reads exactly these names. */
export const PAIRING_FILE = "pairing.json";

/** Folder with the bundled extension: in resources when installed, the build output when running from source. Null when this build has none. */
export async function bundledExtension(): Promise<string | null> {
  const dir = app.isPackaged ? path.join(process.resourcesPath, "extension") : path.resolve(here, "../../../extension/dist");
  return access(path.join(dir, "manifest.json")).then(
    () => dir,
    () => null,
  );
}

interface Where {
  env?: NodeJS.ProcessEnv;
  platform?: string;
  home?: string;
  userData?: string;
  packaged?: boolean;
}

/** The one per-user folder the browser loads the extension from, for the installed app. An unpackaged (dev) run and an isolated run (SPEAKKIT_USER_DATA) keep their own copy under their data folder, so they never read or overwrite the installed app's. */
export function stableExtensionDir({ env = process.env, platform = process.platform, home = app.getPath("home"), userData = app.getPath("userData"), packaged = app.isPackaged }: Where = {}): string {
  if (env.SPEAKKIT_USER_DATA || !packaged) return path.join(userData, "extension");
  if (platform === "win32") return path.join(env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "SpeakKit", "extension");
  return path.join(home, "Library", "Application Support", "SpeakKit", "extension");
}

/** Sandbox data folders of a source run: the main checkout's and every worktree's, found by the `wt` folder this build sits under. */
async function sandboxExtensionDirs(from: string): Promise<string[]> {
  let dir = from;
  while (path.basename(dir) !== "wt" && path.dirname(dir) !== dir) dir = path.dirname(dir);
  if (path.basename(dir) !== "wt") return [];
  const names = await readdir(dir).catch(() => []);
  return [path.join(path.dirname(dir), "dev-data", "extension"), ...names.map((n) => path.join(dir, n, "tmp", "dev-data", "extension"))];
}

/**
 * Folders an earlier build put the extension in (the data folder's own copy, and in a source run the sandbox copies of the worktrees
 * next to this one). A browser may still have one of them loaded, so each that exists keeps receiving the same build.
 */
export async function legacyExtensionDirs(o: { env: NodeJS.ProcessEnv; userData: string; from: string; packaged: boolean }): Promise<string[]> {
  if (o.env.SPEAKKIT_USER_DATA) return [];
  return [path.join(o.userData, "extension"), ...(o.packaged ? [] : await sandboxExtensionDirs(o.from))];
}

const versionOf = async (dir: string): Promise<string | null> => {
  try {
    return (JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as { version?: string }).version ?? null;
  } catch {
    return null; // missing or unreadable manifest: no loadable copy
  }
};

/** Why the folder was not replaced. `locked`: a browser or scanner holds files; `verify`: the copy did not read back as the bundled version; `swap`: the rename failed. */
export class ExtensionSwapError extends Error {
  readonly code: "locked" | "verify" | "swap" | "no-source";
  readonly errno: string | undefined;
  constructor(code: "locked" | "verify" | "swap" | "no-source", errno?: string) {
    super(`extension swap: ${code}`); // no path in the message
    this.name = "ExtensionSwapError";
    this.code = code;
    this.errno = errno;
  }
}

/** Compares dotted numeric versions: negative when a is older. Parts that are not numbers count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

const LOCK_CODES = new Set(["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"]);
const sibling = (dest: string, tag: string) => `${dest}.${tag}`;
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

/** Finishes or undoes a swap that a crash or a kill cut short: a folder that has no manifest comes back from `.old`, leftovers go. A browser never sees a half folder, because the folder only changes by rename. */
export async function recoverExtensionDir(dest: string): Promise<void> {
  const old = sibling(dest, "old");
  if (!(await exists(path.join(dest, "manifest.json"))) && (await exists(path.join(old, "manifest.json")))) {
    await rm(dest, { recursive: true, force: true });
    await rename(old, dest);
  }
  await rm(sibling(dest, "new"), { recursive: true, force: true });
  await rm(old, { recursive: true, force: true });
}

/** Copies the bundle and the current pairing.json into `staging` and checks the version; a failed copy is removed. */
async function stageCopy({ src, dest, staging }: { src: string; dest: string; staging: string }, want: string): Promise<void> {
  try {
    await cp(src, staging, { recursive: true, force: true });
    if (await exists(path.join(dest, PAIRING_FILE))) await cp(path.join(dest, PAIRING_FILE), path.join(staging, PAIRING_FILE));
    if ((await versionOf(staging)) !== want) throw new ExtensionSwapError("verify");
  } catch (e: unknown) {
    await rm(staging, { recursive: true, force: true });
    if (e instanceof ExtensionSwapError) throw e;
    throw new ExtensionSwapError("swap", codeOf(e));
  }
}

/**
 * Brings the bundled extension into `dest` when its version differs (always when `always`, for a source run whose build changes
 * under the same version). The new copy is written beside, read back and checked, then swapped in by rename; a failed swap puts the
 * old folder back. pairing.json travels with it. A folder that is newer than the bundle stays. Returns true when the folder changed;
 * throws ExtensionSwapError with the old folder intact.
 */
export async function syncExtension(src: string, dest: string, { always = false, warn = () => undefined }: { always?: boolean; warn?: (code: string) => void } = {}): Promise<boolean> {
  await recoverExtensionDir(dest);
  const [have, want] = await Promise.all([versionOf(dest), versionOf(src)]);
  if (want === null) throw new ExtensionSwapError("no-source");
  if (!always && have !== null && compareVersions(have, want) >= 0) return false;
  const staging = sibling(dest, "new");
  const old = sibling(dest, "old");
  await mkdir(path.dirname(dest), { recursive: true });
  await stageCopy({ src, dest, staging }, want);
  if (have === null) await rm(dest, { recursive: true, force: true }); // a folder without a readable manifest is no loadable copy
  else {
    try {
      await rename(dest, old);
    } catch (e: unknown) {
      await rm(staging, { recursive: true, force: true });
      throw new ExtensionSwapError(LOCK_CODES.has(codeOf(e)) ? "locked" : "swap", codeOf(e));
    }
  }
  try {
    await rename(staging, dest);
  } catch (e: unknown) {
    if (have !== null) await rename(old, dest); // put the old folder back; if even that fails, recoverExtensionDir restores it at the next start
    await rm(staging, { recursive: true, force: true });
    throw new ExtensionSwapError(LOCK_CODES.has(codeOf(e)) ? "locked" : "swap", codeOf(e));
  }
  await rm(old, { recursive: true, force: true }).catch((e: unknown) => warn(codeOf(e))); // leftovers are removed by recoverExtensionDir at the next start
  return true;
}

/** Writes pairing.json next to the manifest, whole or not at all, readable by this user only where the system has such modes. Never logs what it writes. */
export async function writePairing(dir: string, port: number, token: string): Promise<void> {
  const tmp = path.join(dir, `${PAIRING_FILE}.tmp`);
  await writeFile(tmp, JSON.stringify({ port, token }), { mode: 0o600 });
  await rename(tmp, path.join(dir, PAIRING_FILE));
}

/** Returns a function to call with every state: it rewrites pairing.json when the port or token changed. Writes never overlap. */
export function pairingWriter(dir: string, onError: (code: string) => void): (port: number, token: string) => void {
  let last = "";
  let queue: Promise<void> = Promise.resolve();
  return (port, token) => {
    const key = `${port}:${token}`;
    if (!port || !token || key === last) return;
    last = key;
    queue = queue.then(() =>
      writePairing(dir, port, token).catch((e: unknown) => {
        last = "";
        onError((e as NodeJS.ErrnoException).code ?? "unknown"); // the code only: an error message could carry paths
      }),
    );
  };
}

export interface FolderResult {
  /** Null when this build has no extension or the copy failed. */
  dir: string | null;
  failed: boolean;
  /** The folder holds an older build because the swap failed (code); the old one still works. */
  stale?: string;
  /** When this run replaced the folder with a newer build. */
  updatedMs?: number;
}

type Log = (m: string, code?: string) => void;
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "unknown"; // the code only: an error message could carry paths

/** Gives every legacy folder that still holds an extension the same build; returns their pairing writers. */
async function refreshLegacy(src: string, dest: string, log: Log): Promise<((port: number, token: string) => void)[]> {
  const writers: ((port: number, token: string) => void)[] = [];
  for (const d of await legacyExtensionDirs({ env: process.env, userData: app.getPath("userData"), from: here, packaged: app.isPackaged })) {
    if (path.resolve(d) === path.resolve(dest) || (await versionOf(d)) === null) continue;
    try {
      await syncExtension(src, d, { always: !app.isPackaged });
      writers.push(pairingWriter(d, (code) => log("pairing file not written", code)));
    } catch (e: unknown) {
      log("legacy extension folder not updated", codeOf(e)); // must not break the stable one
    }
  }
  if (writers.length) log("legacy extension folders refreshed");
  return writers;
}

/** Prepares the stable folder at start (and refreshes the legacy ones that exist) and keeps every pairing file current. */
export async function startExtensionFolder(o: { onState(cb: (s: { port: number; token: string }) => void): void; log: Log }): Promise<FolderResult> {
  const src = await bundledExtension();
  if (!src) return { dir: null, failed: false };
  const dest = stableExtensionDir();
  let stale: string | undefined;
  let updatedMs: number | undefined;
  try {
    if (await syncExtension(src, dest, { always: !app.isPackaged, warn: (c) => o.log("extension leftovers not removed", c) })) {
      updatedMs = Date.now();
      o.log("extension folder updated");
    }
  } catch (e: unknown) {
    const code = e instanceof ExtensionSwapError ? e.code : codeOf(e);
    o.log("extension folder not updated", code);
    if ((await versionOf(dest)) === null) return { dir: null, failed: true };
    stale = code; // the old folder is intact and still loads; try again at the next start
  }
  setOnDiskVersion(await versionOf(dest));
  const writers = [pairingWriter(dest, (code) => o.log("pairing file not written", code)), ...(await refreshLegacy(src, dest, o.log))];
  o.onState((s) => writers.forEach((w) => w(s.port, s.token)));
  return { dir: dest, failed: false, ...(stale && { stale }), ...(updatedMs && { updatedMs }) };
}
