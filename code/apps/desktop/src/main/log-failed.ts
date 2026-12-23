import { logEvent } from "./log";

/** For a failure that the caller goes on from: `promise.catch(logFailed("area.what"))`. Only the error's code or name is logged: a message can hold paths or words. */
export const logFailed =
  (evt: string) =>
  (e: unknown): void => {
    const { code, name } = (e ?? {}) as { code?: unknown; name?: unknown };
    logEvent("warn", evt, { ctx: { code: typeof code === "string" ? code : String(name) } });
  };
