import { app } from "electron";
import { access, cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const versionOf = (dir: string) =>
  readFile(path.join(dir, "manifest.json"), "utf8").then(
    (t) => (JSON.parse(t) as { version?: string }).version ?? null,
    () => null,
  );

/**
 * Copies the bundled extension into `dest` when its version differs (always when `always`, for a source run whose build changes
 * under the same version). pairing.json stays. Returns true when files were copied.
 */
export async function syncExtension(src: string, dest: string, always = false): Promise<boolean> {
  const [have, want] = await Promise.all([versionOf(dest), versionOf(src)]);
  if (!always && have !== null && have === want) return false;
  await mkdir(dest, { recursive: true });
  for (const name of await readdir(dest)) if (name !== PAIRING_FILE) await rm(path.join(dest, name), { recursive: true, force: true });
  await cp(src, dest, { recursive: true, force: true });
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
}

type Log = (m: string, code?: string) => void;
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "unknown"; // the code only: an error message could carry paths

/** Gives every legacy folder that still holds an extension the same build; returns their pairing writers. */
async function refreshLegacy(src: string, dest: string, log: Log): Promise<((port: number, token: string) => void)[]> {
  const writers: ((port: number, token: string) => void)[] = [];
  for (const d of await legacyExtensionDirs({ env: process.env, userData: app.getPath("userData"), from: here, packaged: app.isPackaged })) {
    if (path.resolve(d) === path.resolve(dest) || (await versionOf(d)) === null) continue;
    try {
      await syncExtension(src, d, !app.isPackaged);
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
  try {
    if (await syncExtension(src, dest, !app.isPackaged)) o.log("extension folder updated");
  } catch (e: unknown) {
    o.log("extension folder not updated", codeOf(e));
    return { dir: null, failed: true };
  }
  const writers = [pairingWriter(dest, (code) => o.log("pairing file not written", code)), ...(await refreshLegacy(src, dest, o.log))];
  o.onState((s) => writers.forEach((w) => w(s.port, s.token)));
  return { dir: dest, failed: false };
}
