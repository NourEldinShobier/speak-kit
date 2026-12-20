import Store from "electron-store";
import path from "node:path";
import { chmod, constants, copyFile } from "node:fs/promises";
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import * as v from "valibot";
import { AppError } from "../shared/errors";
import { ConfigPatchSchema, type Config, type ConfigPatch } from "../shared/schemas";
import { countDropped } from "../shared/dictation/settings";
import { loadSettings, noticeOf, type SettingsNotice } from "../shared/settings/settings-file";
import { sortKeys } from "../shared/control/settings-registry";
import { setAsideIfCorrupt } from "./set-aside";

export interface ConfigStore {
  /** The live object the features still share (to be retired); `snapshot()` and `patch()` are the way forward. */
  config: Config;
  save(): void;
  /** A frozen copy of the settings as they are now. */
  snapshot(): Readonly<Config>;
  /**
   * Validates the patch, writes the file atomically, then applies it to `config` and runs `apply` (the features that react). If the
   * write or `apply` fails, `config` and the file are back to what they were and the error is thrown (AppError). Side effects `apply`
   * already ran (launch-at-login, shortcuts) are not undone, so `apply` handlers must be idempotent. Runs on the main thread: the write is synchronous.
   */
  patch(patch: ConfigPatch, apply?: (patch: ConfigPatch) => void): void;
  path: string;
  /** Where an unreadable config.json was moved to (the app then started from defaults), else null. */
  recovered: string | null;
  /** Bad fields repaired or a file from a newer app, for the banner in Settings. */
  notice: SettingsNotice | null;
  /** Dictation entries (words, modes, old replacements and corrections) the file had that loading left out, and the copy of the file kept because of it. */
  dropped: { count: number; copy: string | null };
}

const BACKUP = "config.backup.json";

/** The exact original bytes, kept once (an existing backup is never replaced), before the first save that repairs or migrates. Owner-only where the system has modes. */
async function backupOriginal(from: string, to: string): Promise<void> {
  try {
    await copyFile(from, to, constants.COPYFILE_EXCL);
    await chmod(to, 0o600);
  } catch {
    /* already backed up, or no file yet: saving settings must not depend on it */
  }
}

/** config.json as it is, next to itself, before a save writes it without the entries that were dropped. */
async function keepCopy(file: string): Promise<string | null> {
  const copy = file.replace(/\.json$/, `.dropped-${Date.now()}.json`);
  try {
    await copyFile(file, copy);
    return copy;
  } catch {
    return null;
  }
}

/** Writes `text` to a temp file next to `file`, fsyncs it, and renames it over `file`, so a crash or power loss never leaves a half-written or empty file. Owner-only where the system has modes. */
export function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const fd = openSync(tmp, "w", 0o600);
    try {
      writeSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameWithRetry(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Windows: antivirus, OneDrive or the watcher can hold the target for a moment (EPERM/EBUSY/EACCES); retry briefly before failing. */
function renameWithRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try {
      return renameSync(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 4 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    }
  }
}

/** userData/config.json through electron-store (atomic writes), validated with valibot; a file that is not JSON is set aside as config.json.bad. */
export async function openConfig(cwd: string): Promise<ConfigStore> {
  const recovered = await setAsideIfCorrupt(path.join(cwd, "config.json"));
  const store = new Store<Record<string, unknown>>({ name: "config", cwd, clearInvalidConfig: false });
  const loaded = loadSettings(store.store);
  const config = loaded.config;
  if (loaded.needsBackup) await backupOriginal(store.path, path.join(cwd, BACKUP));
  const migrated = Array.isArray(store.store.appliedMigrations) ? store.store.appliedMigrations.filter((x): x is string => typeof x === "string") : [];
  const count = countDropped(store.store.dictation, migrated);
  const copy = count ? await keepCopy(store.path) : null;
  const write = () => writeAtomic(store.path, JSON.stringify(sortKeys(config), null, "\t"));
  // A file from a newer app is never rewritten.
  const save = () => {
    if (loaded.newerVersion === null) write();
  };
  return {
    config,
    path: store.path,
    recovered,
    notice: noticeOf(loaded),
    dropped: { count, copy },
    snapshot: () => Object.freeze(structuredClone(config)),
    save,
    patch: (patch, apply) => {
      if (loaded.newerVersion !== null) throw new AppError({ code: "settings-newer", args: { version: loaded.newerVersion } });
      const checked = v.safeParse(ConfigPatchSchema, patch);
      if (!checked.success) throw new AppError({ code: "settings-invalid", args: { issue: checked.issues[0]?.message ?? null } });
      const before = structuredClone(config);
      Object.assign(config, checked.output);
      try {
        write();
        apply?.(checked.output);
      } catch (e) {
        Object.assign(config, before);
        try {
          write();
        } catch {
          /* the file keeps the last good write; the original error is the one to report */
        }
        throw e instanceof AppError ? e : new AppError({ code: "settings-write-failed", args: { detail: e instanceof Error ? e.message : String(e) } }, { cause: e });
      }
    },
  };
}

/** The Activity line for dictation entries (words, modes, old replacements and corrections) that loading left out; none when nothing was. */
export function droppedNotices({ count, copy }: { count: number; copy: string | null }): { title: string; body: string }[] {
  if (!count) return [];
  const kept = copy ? ` The old file is kept as ${path.basename(copy)}.` : "";
  return [
    {
      title: `${count} dictation ${count === 1 ? "entry" : "entries"} could not be read`,
      body: `Words, modes, replacements or corrections in Settings were broken, repeated or past the 500 words the list holds, and were left out.${kept}`,
    },
  ];
}
