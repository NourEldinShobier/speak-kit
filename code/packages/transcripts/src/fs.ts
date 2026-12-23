import { copyFile, link, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

/** The file system as the store sees it. `write` is atomic: the old file stays whole until the new one is complete. */
export interface Fs {
  read(file: string): Promise<Uint8Array | undefined>;
  /** Up to `length` bytes from `from` (fewer at the end of the file), so long audio is never held whole. */
  readAt(file: string, from: number, length: number): Promise<Uint8Array | undefined>;
  size(file: string): Promise<number | undefined>;
  write(file: string, data: Uint8Array | string): Promise<void>;
  /** Not an error when the file is already gone. */
  remove(file: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  exists(file: string): Promise<boolean>;
  /** Puts the content of `from` at `to` too (a hard link where the disk allows it), replacing `to`. `from` stays. */
  copy(from: string, to: string): Promise<void>;
}

export class DiskFullError extends Error {
  constructor() {
    super("The disk is full.");
  }
}

const code = (e: unknown) => (e as { code?: string }).code;

const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Windows refuses to replace a file while something reads it: a page showing the transcript, antivirus. That passes in a moment, so it is tried again for about a second. */
export async function replaceFile(from: string, to: string): Promise<void> {
  for (let wait = 5; ; wait *= 2) {
    try {
      return await rename(from, to);
    } catch (e) {
      if (wait > 640 || !BUSY.has(code(e) ?? "")) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** Node's file system with write-to-temp-then-rename; a full disk becomes `DiskFullError`. */
export function nodeFs(): Fs {
  return {
    async read(file) {
      try {
        return await readFile(file);
      } catch (e) {
        if (code(e) === "ENOENT") return undefined;
        throw e;
      }
    },
    async readAt(file, from, length) {
      let fh;
      try {
        fh = await open(file, "r");
      } catch (e) {
        if (code(e) === "ENOENT") return undefined;
        throw e;
      }
      try {
        const out = new Uint8Array(length);
        let got = 0;
        while (got < length) {
          const { bytesRead } = await fh.read(out, got, length - got, from + got);
          if (!bytesRead) break;
          got += bytesRead;
        }
        return out.subarray(0, got);
      } finally {
        await fh.close();
      }
    },
    async size(file) {
      try {
        return (await stat(file)).size;
      } catch (e) {
        if (code(e) === "ENOENT") return undefined;
        throw e;
      }
    },
    async write(file, data) {
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        await mkdir(path.dirname(file), { recursive: true });
        const fh = await open(tmp, "w");
        try {
          await fh.writeFile(data);
          await fh.sync(); // a power cut must not leave an empty file under the final name
        } finally {
          await fh.close();
        }
        await replaceFile(tmp, file);
      } catch (e) {
        await rm(tmp, { force: true }).catch(() => {});
        if (code(e) === "ENOSPC" || code(e) === "EDQUOT") throw new DiskFullError();
        throw e;
      }
    },
    remove: (file) => rm(file, { force: true }),
    async rename(from, to) {
      await mkdir(path.dirname(to), { recursive: true });
      await rename(from, to);
    },
    async copy(from, to) {
      await mkdir(path.dirname(to), { recursive: true });
      await rm(to, { force: true });
      try {
        await link(from, to).catch(() => copyFile(from, to));
      } catch (e) {
        if (code(e) === "ENOSPC" || code(e) === "EDQUOT") throw new DiskFullError();
        throw e;
      }
    },
    exists: (file) =>
      stat(file).then(
        () => true,
        () => false,
      ),
  };
}
