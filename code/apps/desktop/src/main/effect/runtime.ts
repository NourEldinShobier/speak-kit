import { Cause, Effect, Layer, ManagedRuntime } from "effect";
import type { ExportDeps, ExportJobs } from "../export/jobs";
import { toAppError, type PilotError } from "./errors";
import { DownloadsLive, DownloadsService, ExportLive, ExportService } from "./services";

/** The composition root of the Effect pilot: downloads and export services only. Dispose it on quit. */
export function makeAppRuntime(exports: ExportDeps | ExportJobs) {
  return ManagedRuntime.make(Layer.mergeAll(DownloadsLive, ExportLive(exports)));
}
/** Storage work only: the downloads service exists before the export feature does. */
export const makeDownloadsRuntime = () => ManagedRuntime.make(DownloadsLive);
export type AppRuntime = ReturnType<typeof makeAppRuntime>;
export type DownloadsRuntime = ReturnType<typeof makeDownloadsRuntime>;

/** The Promise edge: runs a pilot effect and rejects with an AppError (what guardIpc expects), never a raw tagged error. */
export function runApp<A, R extends DownloadsService | ExportService>(rt: ManagedRuntime.ManagedRuntime<R, never>, eff: Effect.Effect<A, PilotError, R>): Promise<A> {
  return rt.runPromise(eff.pipe(Effect.catchCause((c) => Effect.fail(toAppError(Cause.squash(c))))));
}
