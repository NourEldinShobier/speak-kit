import path from "node:path";
import { canonical } from "@speakkit/engine";

/** Where this run keeps its data: SPEAKKIT_USER_DATA when set (tests, portable), else a folder per build, so an unpackaged (dev) run never touches the installed app's data. */
export function userDataDir(o: { env: NodeJS.ProcessEnv; packaged: boolean; appData: string }): string {
  return o.env.SPEAKKIT_USER_DATA ?? path.join(o.appData, "@speakkit", o.packaged ? "desktop" : "desktop-dev");
}

/** The installed app's models folder (<appData>/@speakkit/desktop/models), the one folder an unpackaged run may read models from. */
export const installedModelsDir = (appData: string) => path.join(appData, "@speakkit", "desktop", "models");

/** Models folder for this run: SPEAKKIT_MODELS_DIR when set; an unpackaged (dev) run with no variable reads the installed app's folder when it holds models, so nothing downloads twice; else <dataDir>/models. removeDownloads refuses a folder outside the data folder; the engine refuses every write into it once `modelsReadOnly` marks it. */
export function modelsDirFor(o: { env: NodeJS.ProcessEnv; packaged: boolean; appData: string; dataDir: string; hasModels: (dir: string) => boolean }): string {
  if (o.env.SPEAKKIT_MODELS_DIR) return o.env.SPEAKKIT_MODELS_DIR;
  const installed = installedModelsDir(o.appData);
  return !o.packaged && o.hasModels(installed) ? installed : path.join(o.dataDir, "models");
}

/** An unpackaged (dev) run must never write into the installed app's models folder, however it was chosen. */
export const modelsReadOnly = (o: { packaged: boolean; appData: string; modelsDir: string }): boolean => !o.packaged && canonical(o.modelsDir) === canonical(installedModelsDir(o.appData));
