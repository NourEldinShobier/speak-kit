import { Cause, Effect, Layer, ManagedRuntime } from "effect";
import type { ExportDeps, ExportJobs } from "../export/jobs";
import { toAppError, type PilotError } from "./errors";
import type { ConfigStore } from "../config";
import type { Logger } from "../context";
import type { AppError } from "../../shared/errors";
import { ConfigLive, ConfigService, DownloadsLive, DownloadsService, ExportLive, ExportService, LogLive, LogService, type ExportSlot } from "./services";

/** The root of the main process: downloads, exports, config and log as one layer, one runtime. Dispose it on quit (finalizers run once; running exports are cancelled). */
export const makeRootRuntime = (o: { config: ConfigStore; log: Logger; exports: ExportDeps | ExportJobs | ExportSlot }) =>
  ManagedRuntime.make(Layer.mergeAll(DownloadsLive, ExportLive(o.exports), ConfigLive(o.config), LogLive(o.log)));
export type RootRuntime = ReturnType<typeof makeRootRuntime>;
export type DownloadsRuntime = ManagedRuntime.ManagedRuntime<DownloadsService, never>;

/** The Promise edge: runs a pilot effect and rejects with an AppError (what guardIpc expects), never a raw tagged error. */
export function runApp<A, R extends DownloadsService | ExportService | ConfigService | LogService>(
  rt: ManagedRuntime.ManagedRuntime<R, never>,
  eff: Effect.Effect<A, PilotError | AppError, R>,
): Promise<A> {
  return rt.runPromise(eff.pipe(Effect.catchCause((c) => Effect.fail(toAppError(Cause.squash(c))))));
}
