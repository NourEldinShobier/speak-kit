import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { DOWNLOAD_ENTRIES, type DownloadKind } from "../shared/app-data";

export async function dirSize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0; // missing or unreadable: nothing to count
  }
  const sizes = await Promise.all(
    entries.map((e) => {
      const p = path.join(dir, e.name);
      return e.isDirectory()
        ? dirSize(p)
        : stat(p).then(
            (s) => s.size,
            () => 0,
          );
    }),
  );
  return sizes.reduce((a, b) => a + b, 0);
}

/** Absolute folder per entry. `modelsDir` may be overridden (SPEAKKIT_MODELS_DIR) and then sits outside `root`. */
export function downloadDirs(root: string, modelsDir = path.join(root, DOWNLOAD_ENTRIES.models)): Record<DownloadKind, string> {
  const dirs = {} as Record<DownloadKind, string>;
  for (const kind of Object.keys(DOWNLOAD_ENTRIES) as DownloadKind[]) dirs[kind] = path.join(root, DOWNLOAD_ENTRIES[kind]);
  dirs.models = modelsDir;
  return dirs;
}

/** Sizes in bytes for the Storage page: models and caches (exports, OCR data). */
export async function measureDownloads(root: string, modelsDir?: string) {
  const d = downloadDirs(root, modelsDir);
  const [models, exports, ocr] = await Promise.all([d.models, d.exports, d.ocr].map(dirSize));
  return { modelsBytes: models!, cacheBytes: exports! + ocr! };
}
