import { Context, Effect, Layer } from "effect";
import type { ExportView, ExportOptions } from "../../shared/export";
import type { DownloadsReport } from "../../shared/app-data";
import { measureDownloads, removeDownloads } from "../downloads";
import { ExportJobs, type ExportDeps } from "../export/jobs";
import { ExportError, StorageError } from "./errors";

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

/** Jobs live as long as the layer's scope: releasing it (runtime dispose) cancels every running export. */
export const ExportLive = (source: ExportDeps | ExportJobs) =>
  Layer.effect(ExportService)(
    Effect.gen(function* () {
      const jobs = source instanceof ExportJobs ? source : new ExportJobs(source);
      yield* Effect.addFinalizer(() => Effect.sync(() => jobs.cancelAll()));
      return {
        start: (o) => Effect.tryPromise({ try: () => jobs.start(o), catch: (cause) => new ExportError({ cause }) }),
        cancel: (id) => Effect.tryPromise({ try: () => jobs.cancel(id), catch: (cause) => new ExportError({ cause }) }),
      };
    }),
  );
