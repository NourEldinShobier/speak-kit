/**
 * Everything Speak Kit stores sits under one folder per OS (Electron `userData`: `%APPDATA%\@speakkit\desktop`,
 * `~/Library/Application Support/@speakkit/desktop`, `~/.config/@speakkit/desktop`). These entries are downloaded or generated and can be
 * fetched again, so the uninstaller and Settings > Storage remove them. `build/installer.nsh` repeats the names; a test keeps both in step.
 */
export const DOWNLOAD_ENTRIES = {
  /** Kokoro voice model (Hugging Face cache layout). */
  models: "models",
  /** Finished and partial audio exports. */
  exports: "exports",
  /** Chromium's IndexedDB, where tesseract.js keeps the OCR language data. */
  ocr: "IndexedDB",
} as const;


export type DownloadKind = keyof typeof DOWNLOAD_ENTRIES;

/** Never removed: the person's own data. */
export const KEPT_ENTRIES = ["library", "config.json", "token", "logs"] as const;
