import type { IpcMain, IpcMainInvokeEvent } from "electron";
import * as v from "valibot";
import { AppError } from "../shared/errors";

interface ValidatedIpc<M extends string> {
  methods: readonly M[];
  channel(m: M): string;
  /** Valibot schema of each method's argument list. */
  args: Record<M, v.GenericSchema<unknown[]>>;
  handler(m: M): (...args: unknown[]) => unknown;
  /** true when the event comes from a window the app created */
  trusted(e: IpcMainInvokeEvent): boolean;
  /** Sees every failure (with its cause) before it is mapped for the renderer; defaults to the app log, so nothing is swallowed. */
  onError?(m: M, error: AppError): void;
}

type OnError = (name: string, error: AppError) => void;

/** Default sink: the app log. Loaded lazily so importing the adapter does not pull electron-log. */
function logFailure(name: string, error: AppError): void {
  void import("./log")
    .then((l) => l.logEvent("error", "ipc.error", { err: error.cause ?? error, ctx: { name, code: error.code } }))
    .catch(() => console.error("ipc.error", name, error.code));
}

/** A plain throw keeps its message only as `cause` (it may hold paths or SQL), never on the wire. */
function toAppError(err: unknown): AppError {
  return err instanceof AppError ? err : new AppError({ code: "unexpected", args: { detail: "internal error" } }, { cause: err });
}

/**
 * The adapter core: runs `fn` and rejects with an AppError whose code reaches the renderer. Only code and args cross; the cause
 * stays in main and goes to `onError` (default: the log). A throwing `onError` never replaces the original failure.
 */
export async function guardIpc<T>(name: string, onError: OnError | undefined, fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const fault = toAppError(err);
    try {
      (onError ?? logFailure)(name, fault);
    } catch {
      // the hook must not hide the real failure
    }
    throw fault;
  }
}

/** Every handler result resolves as is; every failure (sender, arguments, sync or async throw) rejects through `guardIpc`. */
export function registerValidatedIpc<M extends string>(ipcMain: IpcMain, o: ValidatedIpc<M>): void {
  for (const m of o.methods)
    ipcMain.handle(o.channel(m), (e, ...args) =>
      guardIpc(m, o.onError as OnError | undefined, () => {
        if (!o.trusted(e)) throw new AppError({ code: "ipc-untrusted" });
        const parsed = v.safeParse(o.args[m], args);
        if (!parsed.success) {
          // path + expected type only: valibot's message and `received` carry the argument value
          const i = parsed.issues[0]!;
          const where = i.path?.map((p) => String(p.key)).join(".") ?? "";
          throw new AppError({ code: "ipc-invalid-args", args: { method: m, issue: `${where}: expected ${i.expected ?? i.kind}` } });
        }
        return o.handler(m)(...parsed.output);
      }),
    );
}
