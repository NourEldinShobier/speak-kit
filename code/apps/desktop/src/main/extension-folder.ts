import { app } from "electron";
import { access, cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devDir } from "./renderer-page";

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

/** The stable per-user folder the browser loads the extension from. A dev run keeps its own copy under its data folder. */
export function stableExtensionDir(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, home: string = app.getPath("home")): string {
  const dev = devDir();
  if (dev) return path.join(dev, "extension");
  if (platform === "win32") return path.join(env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "SpeakKit", "extension");
  return path.join(home, "Library", "Application Support", "SpeakKit", "extension");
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

/** Prepares the stable folder at start and keeps its pairing file current. Returns the folder, or null when this build has no extension. */
export async function startExtensionFolder(o: { onState(cb: (s: { port: number; token: string }) => void): void; log: (m: string, code?: string) => void }): Promise<string | null> {
  const src = await bundledExtension();
  if (!src) return null;
  const dest = stableExtensionDir();
  const write = pairingWriter(dest, (code) => o.log("pairing file not written", code));
  try {
    if (await syncExtension(src, dest, !app.isPackaged)) o.log("extension folder updated");
  } catch (e: unknown) {
    o.log("extension folder not updated", (e as NodeJS.ErrnoException).code ?? "unknown");
    return null;
  }
  o.onState((s) => write(s.port, s.token));
  return dest;
}
