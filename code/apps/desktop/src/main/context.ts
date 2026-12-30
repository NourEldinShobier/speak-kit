import type { Activity, AppState, UiEvent } from "../shared/ipc";
import type { Config, ConfigPatch } from "../shared/schemas";
import type { ServerApi } from "./server-api";

export interface Logger {
  info(...a: unknown[]): void;
  warn(...a: unknown[]): void;
  error(...a: unknown[]): void;
}

export type ActivityEntry = Pick<Activity, "kind" | "title" | "body"> & { tag?: string | undefined };

/** What the desktop features (reading, exports, updates, tray) share with the main process. */
export interface Ctx {
  state: AppState;
  config: Config;
  saveConfig(): void;
  /** A validated, atomic, rolled-back change of the renderer-editable settings (ConfigStore.patch). */
  patchConfig(patch: ConfigPatch): void;
  /** Sends the state to every open window and returns it. */
  publish(): AppState;
  /** Extra windows register here to get every published state. */
  sinks: Set<(state: AppState) => void>;
  /** Brings the main window forward. */
  showWindow(): void;
  /** Event for the main window only. */
  sendUi(e: UiEvent): void;
  addActivity(entry: ActivityEntry): void;
  server: ServerApi;
  log: Logger;
  /** True while the main window is visible and focused. */
  looking(): boolean;
}
