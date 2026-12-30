import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { installedModelsDir, modelsDirFor, modelsReadOnly, userDataDir } from "./user-data";

describe("userDataDir", () => {
  const appData = path.join("x", "AppData");
  it("keeps the installed app and a dev run apart", () => {
    expect(userDataDir({ env: {}, packaged: true, appData })).toBe(path.join(appData, "@speakkit", "desktop"));
    expect(userDataDir({ env: {}, packaged: false, appData })).toBe(path.join(appData, "@speakkit", "desktop-dev"));
  });
  it("lets SPEAKKIT_USER_DATA win", () => {
    expect(userDataDir({ env: { SPEAKKIT_USER_DATA: "t" }, packaged: false, appData })).toBe("t");
  });
});

describe("modelsDirFor", () => {
  const appData = path.join("x", "AppData");
  const installed = path.join(appData, "@speakkit", "desktop", "models");
  const base = { env: {}, appData, dataDir: path.join("d"), hasModels: () => true };
  it("dev reads the installed app's models when that folder exists", () => {
    expect(modelsDirFor({ ...base, packaged: false })).toBe(installed);
  });
  it("dev falls back to its own folder when the installed one is missing or empty", () => {
    expect(modelsDirFor({ ...base, packaged: false, hasModels: () => false })).toBe(path.join("d", "models"));
  });
  it("the installed app and SPEAKKIT_MODELS_DIR are unchanged", () => {
    expect(modelsDirFor({ ...base, packaged: true })).toBe(path.join("d", "models"));
    expect(modelsDirFor({ ...base, packaged: false, env: { SPEAKKIT_MODELS_DIR: "m" } })).toBe("m"); // dev.mjs isolated mode sets it: it wins over the installed folder // dev.mjs isolated mode sets it: it wins
    expect(modelsDirFor({ ...base, packaged: true, env: { SPEAKKIT_MODELS_DIR: "m" } })).toBe("m");
  });
});

describe("modelsReadOnly", () => {
  const appData = path.join("a", "AppData");
  it("is set for a dev run on the installed folder, not for packaged or own folders", async () => {
    const installed = installedModelsDir(appData);
    expect(await modelsReadOnly({ packaged: false, appData, modelsDir: installed })).toBe(true);
    expect(await modelsReadOnly({ packaged: true, appData, modelsDir: installed })).toBe(false);
    expect(await modelsReadOnly({ packaged: false, appData, modelsDir: path.join("d", "models") })).toBe(false);
  });
  it("stays set when SPEAKKIT_MODELS_DIR (e.g. from the dev runner) names the installed folder", async () => {
    const installed = installedModelsDir(appData);
    const modelsDir = modelsDirFor({ env: { SPEAKKIT_MODELS_DIR: installed }, packaged: false, appData, dataDir: path.join("d"), hasModels: () => false });
    expect(await modelsReadOnly({ packaged: false, appData, modelsDir })).toBe(true);
  });
});
