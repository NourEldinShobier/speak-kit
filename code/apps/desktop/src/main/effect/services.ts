import { Context, Effect, Layer } from "effect";
import type { ExportView, ExportOptions } from "../../shared/export";
import type { DownloadsReport } from "../../shared/app-data";
import { measureDownloads, removeDownloads } from "../downloads";
import { ExportJobs, type ExportDeps } from "../export/jobs";
import type { ConfigPatch } from "../../shared/schemas";
import type { ConfigStore } from "../config";
import type { Logger } from "../context";
import type { AppError } from "../../shared/errors";
import { ExportError, StorageError, toAppError } from "./errors";

export class DownloadsService extends Context.Service<
  DownloadsService,
  {
    measure(root: string, modelsDir?: string): Effect.Effect<{ modelsBytes: number; cacheBytes: number }, StorageError>;
    /** Interrupting the fiber aborts the run between folders. */
    remove(root: string, modelsDir?: string): Effect.Effect<DownloadsReport, StorageError>;
  }
>()("speakkit/Downloads") {}

export const DownloadsLive = Layer.succeed(DownloadsService)({
  measure: (root, modelsDir) => Effect.tryPromise({ try: () => measureDownloads(root, modelsDir), catch: (cause) => new StorageError({ cause }) }),
  remove: (root, modelsDir) =>
    Effect.tryPromise({ try: (signal) => removeDownloads(root, modelsDir, undefined, signal), catch: (cause) => new StorageError({ cause }) }),
});

export class ExportService extends Context.Service<
  ExportService,
  {
    start(o: ExportOptions): Effect.Effect<ExportView, ExportError>;
    cancel(id: string): Effect.Effect<void, ExportError>;
  }
>()("speakkit/Export") {}

/** The export jobs, bound once the desktop exists (the root runtime is built before it). Using them earlier is a programming error. */
export class ExportSlot {
  #jobs: ExportJobs | null = null;
  bind(jobs: ExportJobs): void {
    this.#jobs = jobs;
  }
  get jobs(): ExportJobs {
    if (!this.#jobs) throw new Error("exports are not ready");
    return this.#jobs;
  }
  cancelAll(): void {
    this.#jobs?.cancelAll();
  }
}

/** Jobs live as long as the layer's scope: releasing it (runtime dispose) cancels every running export. */
export const ExportLive = (source: ExportDeps | ExportJobs | ExportSlot) =>
  Layer.effect(ExportService)(
    Effect.gen(function* () {
      const slot = source instanceof ExportSlot ? source : new ExportSlot();
      if (!(source instanceof ExportSlot)) slot.bind(source instanceof ExportJobs ? source : new ExportJobs(source));
      yield* Effect.addFinalizer(() => Effect.sync(() => slot.cancelAll()));
      return {
        start: (o) => Effect.tryPromise({ try: () => slot.jobs.start(o), catch: (cause) => new ExportError({ cause }) }),
        cancel: (id) => Effect.tryPromise({ try: () => slot.jobs.cancel(id), catch: (cause) => new ExportError({ cause }) }),
      };
    }),
  );

/** Settings as a service: reads are frozen snapshots; `patch` is validated, written atomically and rolled back on failure (fails with AppError). */
export class ConfigService extends Context.Service<
  ConfigService,
  {
    snapshot(): Readonly<ConfigStore["config"]>;
    patch(patch: ConfigPatch, apply?: (patch: ConfigPatch) => void): Effect.Effect<void, AppError>;
  }
>()("speakkit/Config") {}

export const ConfigLive = (store: ConfigStore) =>
  Layer.succeed(ConfigService)({
    snapshot: () => store.snapshot(),
    patch: (patch, apply) => Effect.try({ try: () => store.patch(patch, apply), catch: (e) => toAppError(e) }),
  });

/** The app log as a service, so a Test Layer can capture lines. */
export class LogService extends Context.Service<LogService, Logger>()("speakkit/Log") {}
export const LogLive = (log: Logger) => Layer.succeed(LogService)(log);
