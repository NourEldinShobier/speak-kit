import { Data } from "effect";
import { AppError, toDesktopError } from "../../shared/errors";

/** Storage (downloaded models, caches) could not be measured or removed. */
export class StorageError extends Data.TaggedError("StorageError")<{ cause: unknown }> {}
/** An export could not be started; `cause` is the AppError when the job module raised one. */
export class ExportError extends Data.TaggedError("ExportError")<{ cause: unknown }> {}

export type PilotError = StorageError | ExportError;

/** The one mapping from a tagged error to the IPC error: a wrapped AppError keeps its code, anything else becomes `unexpected`. */
export function toAppError(e: unknown): AppError {
  const cause = e instanceof StorageError || e instanceof ExportError ? e.cause : e;
  return cause instanceof AppError ? cause : new AppError(toDesktopError(cause), { cause });
}
