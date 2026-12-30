import { mkdir, rm, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { DownloadError } from "@speakkit/engine";
import { AppError } from "../shared/errors";
import type { SystemDialogEvent } from "../shared/system-dialog";

let sink: (e: SystemDialogEvent) => void = () => undefined;
/** Where the events go (the main window); set once at start. */
export const setSystemDialogSink = (f: (e: SystemDialogEvent) => void): void => {
  sink = f;
};
export const emitSystemDialog = (e: SystemDialogEvent): void => sink(e);

export interface FailedModel {
  id: string;
  name: string;
  bytes: number;
  sha256?: string | undefined;
}

/** Free bytes on the drive of `dir`; null when the system cannot say (then a failed write is not called a full disk). */
export async function freeBytesOf(dir: string): Promise<number | null> {
  try {
    const s = await statfs(dir);
    return s.bavail * s.bsize;
  } catch {
    return null; // shortcut: an unreadable drive reports nothing; the download card still shows the failure
  }
}

/** The dialog a failed model download deserves: a bad checksum (K4) or a drive with less free space than the model needs (K3). */
export async function dialogForFailure(
  e: unknown,
  m: FailedModel,
  { modelsDir, free = freeBytesOf }: { modelsDir: string; free?: ((dir: string) => Promise<number | null>) | undefined },
): Promise<SystemDialogEvent | null> {
  if (!(e instanceof DownloadError)) return null;
  if (e.kind === "checksum") return { kind: "model-checksum", modelId: m.id, model: m.name, expected: m.sha256 ?? null, got: e.gotSha256 ?? null };
  if (e.kind !== "disk") return null;
  const left = await free(modelsDir);
  if (left === null || left >= m.bytes) return null; // permission errors share the "disk" kind; only a truly short drive is K3
  return { kind: "disk-full", modelId: m.id, model: m.name, needBytes: m.bytes, freeBytes: left, drive: path.parse(path.resolve(modelsDir)).root };
}

/** Room a models folder needs before it is accepted: the smallest speech model plus slack; the download itself still checks its own size. */
export const MIN_MODELS_FOLDER_BYTES = 1e9;

/** A folder the models may be kept in: not the installed app's read-only folder in a dev run, writable, with room. Nothing in it is moved or deleted (the probe file is removed). */
export async function checkModelsFolder(dir: string, o: { readOnly(dir: string): Promise<boolean>; free?: (dir: string) => Promise<number | null> }): Promise<void> {
  if (await o.readOnly(dir)) throw new AppError({ code: "models-folder-invalid", args: { reason: "read-only", needBytes: 0, freeBytes: 0 } });
  const probe = path.join(dir, `.speakkit-write-${process.pid}`);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(probe, "");
    await rm(probe, { force: true });
  } catch (e) {
    throw new AppError({ code: "models-folder-invalid", args: { reason: "not-writable", needBytes: 0, freeBytes: 0 } }, { cause: e });
  }
  const left = await (o.free ?? freeBytesOf)(dir);
  if (left !== null && left < MIN_MODELS_FOLDER_BYTES) throw new AppError({ code: "models-folder-invalid", args: { reason: "no-space", needBytes: MIN_MODELS_FOLDER_BYTES, freeBytes: left } });
}

/** The same failure as a typed AppError, for the call that asked for the work. */
export function appErrorFor(ev: SystemDialogEvent): AppError | null {
  if (ev.kind === "disk-full") return new AppError({ code: "disk-full", args: { model: ev.model, needBytes: ev.needBytes, freeBytes: ev.freeBytes } });
  if (ev.kind === "model-checksum") return new AppError({ code: "model-checksum", args: { model: ev.model } });
  if (ev.kind === "mic-blocked") return new AppError({ code: "mic-blocked" });
  return null;
}

export interface RepairDeps {
  catalog(): FailedModel[];
  modelsDir: string;
  remove(id: string): Promise<unknown>;
  download(id: string): Promise<unknown>;
  installed(id: string): Promise<boolean>;
  failure(id: string): unknown;
  transfers: { onChange(cb: (l: { id: string; fraction: number; etaSeconds?: number }[]) => void): () => void };
  cancel(id: string): void;
  free?: (dir: string) => Promise<number | null>;
}

/** Repair (K10): deletes the bad file, downloads a fresh copy, and reports progress as events. A cancel ends it without an error. */
export function createRepair(d: RepairDeps) {
  const active = new Set<string>();
  return {
    async repair(id: string): Promise<void> {
      const m = d.catalog().find((x) => x.id === id);
      if (!m) throw new AppError({ code: "unexpected", args: { detail: `unknown model ${id}` } });
      const send = (state: "running" | "done" | "failed", fraction: number, eta: number | null) =>
        emitSystemDialog({ kind: "model-repair-progress", modelId: id, model: m.name, doneBytes: Math.round(fraction * m.bytes), totalBytes: m.bytes, secondsLeft: eta, state });
      active.add(id);
      send("running", 0, null);
      const off = d.transfers.onChange((l) => {
        const t = l.find((x) => x.id === id);
        if (t) send("running", t.fraction, t.etaSeconds ?? null);
      });
      try {
        await d.remove(id);
        await d.download(id);
      } finally {
        off();
        active.delete(id);
      }
      if (await d.installed(id)) return send("done", 1, null);
      send("failed", 0, null);
      const ev = await dialogForFailure(d.failure(id), m, d);
      const err = ev ? appErrorFor(ev) : null;
      if (err) throw err;
    },
    cancel(id: string): void {
      if (active.has(id)) d.cancel(id);
    },
  };
}

let repairer: ReturnType<typeof createRepair> | undefined;
export const setRepairer = (r: ReturnType<typeof createRepair>): void => {
  repairer = r;
};

/** The host actions behind the dialog buttons that need main. Choosing a folder only stores it; the models move there at the next start. */
export function createSystemDialogHandlers(d: { pickFolder(): Promise<string | null>; checkFolder(dir: string): Promise<void>; saveModelsFolder(dir: string): Promise<unknown> }) {
  return {
    chooseModelsFolder: async () => {
      const dir = await d.pickFolder();
      if (!dir) return null;
      await d.checkFolder(dir);
      await d.saveModelsFolder(dir);
      return dir;
    },
    repairModel: async (id: string) => {
      await repairer?.repair(id);
    },
    cancelRepair: async (id: string) => repairer?.cancel(id),
  };
}
