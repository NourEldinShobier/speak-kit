// Which folder the speech models are kept in, decided before the config is loaded.
import { app } from "electron";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { setModelsReadOnly } from "@speakkit/engine";
import { installedModelsDir, modelsDirFor, modelsReadOnly } from "./user-data";

/** The folder chosen in the disk-full dialog, read straight from config.json because the config loads later than the models folder is needed. */
async function savedModelsFolder(dataDir: string): Promise<string> {
  try {
    const j = JSON.parse(await readFile(path.join(dataDir, "config.json"), "utf8")) as { modelsFolder?: unknown; config?: { modelsFolder?: unknown } };
    const f = j.modelsFolder ?? j.config?.modelsFolder;
    return typeof f === "string" ? f : "";
  } catch {
    return ""; // no config yet, or one the loader will repair: the default folder
  }
}

async function hasModels(dir: string): Promise<boolean> {
  const stt = await access(path.join(dir, "stt")).then(
    () => true,
    () => false,
  );
  return stt && (await readdir(dir)).length > 0;
}

/** The models folder for this run, marked read-only when it is the installed app's and this run is unpackaged. */
export async function resolveModelsDir(dataDir: string): Promise<string> {
  const saved = await savedModelsFolder(dataDir);
  const env = saved && !process.env.SPEAKKIT_MODELS_DIR ? { ...process.env, SPEAKKIT_MODELS_DIR: saved } : process.env;
  const appData = app.getPath("appData");
  const installed = !env.SPEAKKIT_MODELS_DIR && !app.isPackaged && (await hasModels(installedModelsDir(appData)));
  const modelsDir = modelsDirFor({ env, packaged: app.isPackaged, appData, dataDir, hasModels: () => installed });
  await setModelsReadOnly(modelsDir, await modelsReadOnly({ packaged: app.isPackaged, appData, modelsDir }));
  return modelsDir;
}
