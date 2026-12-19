import { app, type BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devTitle, pageUrl } from "./dev-url";
import { testEnv } from "./test-env";

const here = path.dirname(fileURLToPath(import.meta.url));
const devUrl = () => (__TEST_CODE__ ? testEnv().devUrl : undefined);

/** The data folder for dev-only window state; undefined everywhere but an unpackaged `pnpm dev` run. */
export const devDir = (): string | undefined => (__TEST_CODE__ && devUrl() ? app.getPath("userData") : undefined);

/** The name to show a user: with " (Dev)" in an unpackaged `pnpm dev` run, unchanged everywhere else. */
export const shownName = (name: string): string => (devDir() ? devTitle(name) : name);

/** The renderer page URL for this run; the dev server only exists in an unpackaged run of a build that carries test code. */
export const rendererUrl = (name: string, builtDir = path.join(here, "../renderer")): string => pageUrl(name, devUrl(), builtDir);

/** Loads a built renderer page as a file, as before, or from the dev server when one is set. */
export function loadRenderer(w: BrowserWindow, name: string): Promise<void> {
  const dev = devUrl();
  return dev ? w.loadURL(pageUrl(name, dev, "")) : w.loadFile(path.join(here, "../renderer", name));
}
