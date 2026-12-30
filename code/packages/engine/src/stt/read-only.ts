import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";

/** A write was refused because the models folder belongs to the installed app. */
export class ModelsReadOnlyError extends Error {
  readonly code = "models-read-only";
  constructor() {
    super("Speech model missing. Install it from the installed Speak Kit app.");
    this.name = "ModelsReadOnlyError";
  }
}

const roots = new Set<string>();
/** The marked folders as they were given, for `isMarkedReadOnly`. */
const marked = new Set<string>();
/** Symlinks, junctions and 8.3 names resolve to the real folder; a path that does not exist yet resolves its nearest existing parent. Case folds only where the filesystem does. */
export async function canonical(p: string): Promise<string> {
  let cur = resolve(p);
  let tail = "";
  for (;;) {
    try {
      cur = (await realpath(cur)) + tail;
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      const up = resolve(cur, "..");
      if (up === cur) return resolve(p);
      tail = sep + cur.slice(up.length).replace(/^[\\/]+/, "") + tail;
      cur = up;
    }
  }
  return process.platform === "win32" || process.platform === "darwin" ? cur.toLowerCase() : cur;
}

/** Marks a models folder read-only for this process (dev run reading the installed app's models). Every download, repair, replace and delete under it then throws. */
export async function setModelsReadOnly(dir: string, readOnly = true): Promise<void> {
  const root = await canonical(dir);
  if (readOnly) {
    roots.add(root);
    marked.add(resolve(dir));
  } else {
    roots.delete(root);
    marked.delete(resolve(dir));
  }
}

/** Whether this very folder was marked, without looking at the disk: for a caller that holds the marked path itself. Before a write, use `assertModelsWritable`. */
export const isMarkedReadOnly = (dir: string): boolean => marked.has(resolve(dir));

export async function isModelsReadOnly(path: string): Promise<boolean> {
  const p = await canonical(path);
  for (const r of roots) if (p === r || p.startsWith(r + sep)) return true;
  return false;
}

/** Call before any write under a models folder. */
export async function assertModelsWritable(path: string): Promise<void> {
  if (await isModelsReadOnly(path)) throw new ModelsReadOnlyError();
}
