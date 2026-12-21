import { realpathSync } from "node:fs";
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
/** Symlinks, junctions and 8.3 names resolve to the real folder; a path that does not exist yet resolves its nearest existing parent. Case folds only where the filesystem does. */
export function canonical(p: string): string {
  let cur = resolve(p);
  let tail = "";
  for (;;) {
    try {
      cur = realpathSync.native(cur) + tail;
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
const norm = canonical;

/** Marks a models folder read-only for this process (dev run reading the installed app's models). Every download, repair, replace and delete under it then throws. */
export function setModelsReadOnly(dir: string, readOnly = true): void {
  if (readOnly) roots.add(norm(dir));
  else roots.delete(norm(dir));
}

export function isModelsReadOnly(path: string): boolean {
  const p = norm(path);
  for (const r of roots) if (p === r || p.startsWith(r + sep)) return true;
  return false;
}

/** Call before any write under a models folder. */
export function assertModelsWritable(path: string): void {
  if (isModelsReadOnly(path)) throw new ModelsReadOnlyError();
}
