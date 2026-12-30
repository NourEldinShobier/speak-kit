import { clipboard, shell } from "electron";
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import type { ExtensionAction, ExtensionInfo, ExtensionOpen } from "../shared/ipc";
import { defaultBrowserId, detectBrowsers, pickBrowser, type Browser } from "./browsers";
import type { Ctx } from "./context";
import { browserStatuses } from "./browser-status";
import { startExtensionFolder, type FolderResult } from "./extension-folder";
import { getOnDiskVersion } from "./extension-disk";
import { launchEnv } from "./system/launch-env";

/** The program and arguments that open a browser's extensions page: the browser itself, never the system's handler for the address. */
export function launchCommand(b: Browser, platform: string = process.platform): { file: string; args: string[] } {
  const url = `${b.scheme}://extensions`;
  return platform === "darwin" ? { file: "open", args: ["-a", b.exe, url] } : { file: b.exe, args: [url] };
}

/** Starts a program detached; true once it has started. */
export const launchDetached = (file: string, args: string[]): Promise<boolean> =>
  new Promise((resolve) => {
    const p = spawn(file, args, { detached: true, stdio: "ignore", env: launchEnv() });
    p.once("error", () => resolve(false));
    p.once("spawn", () => (p.unref(), resolve(true)));
  });

interface OpenDeps {
  detect(): Promise<Browser[]>;
  launch(file: string, args: string[]): Promise<boolean>;
  platform?: string;
}

/** Opens the extensions page of one of the detected browsers; an id that was not detected is refused and nothing starts. */
export async function openExtensionsPage(id: string, d: OpenDeps): Promise<ExtensionOpen & { browser?: string }> {
  const b = (await d.detect()).find((x) => x.id === id);
  if (!b) return { ok: false, error: { code: "browser-not-found" } };
  const { file, args } = launchCommand(b, d.platform);
  if (!(await d.launch(file, args))) return { ok: false, error: { code: "browser-open-failed", args: { name: b.name } } };
  return { ok: true, browser: b.id };
}

interface InstallOptions {
  /** The test hook is on: nothing opens a browser. */
  test: boolean;
}

interface ActionDeps {
  writeText(t: string): void;
  showItem(p: string): void;
  openPath(p: string): Promise<string>;
}

const hasManifest = (dir: string) =>
  access(path.join(dir, "manifest.json")).then(
    () => true,
    () => false,
  );

/** Copy and show, checked against the disk at click time: a folder that is gone or has no manifest.json is an error, never a silent no-op. */
export function folderActions(folder: Promise<FolderResult>, d: ActionDeps) {
  return {
    copy: async (): Promise<ExtensionAction> => {
      const { dir } = await folder;
      if (!dir || !(await hasManifest(dir))) return { ok: false, reason: "missing" };
      d.writeText(dir);
      return { ok: true };
    },
    show: async (): Promise<ExtensionAction> => {
      const { dir } = await folder;
      if (!dir) return { ok: false, reason: "missing" };
      if (await hasManifest(dir)) return (d.showItem(path.join(dir, "manifest.json")), { ok: true });
      await d.openPath(dir); // nothing to select: open what is there
      return { ok: false, reason: "missing" };
    },
  };
}

/** The IPC methods of the guided extension install. The folder is prepared in the background; state reports `ready` once it is, and each action waits for it. */
export function createExtensionInstall(ctx: Pick<Ctx, "state" | "config" | "saveConfig" | "sinks" | "log" | "publish">, o: InstallOptions) {
  let done: FolderResult | null = null;
  const folder = startExtensionFolder({
    onState: (cb) => (ctx.sinks.add(cb), cb(ctx.state)),
    log: (m, code) => ctx.log.warn(m, ...(code ? [code] : [])),
  }).then((r) => (done = r));
  const connected = () => !!ctx.state.pairing.lastSeenMs;
  const actions = folderActions(folder, {
    writeText: (t) => clipboard.writeText(t),
    showItem: (p) => !o.test && shell.showItemInFolder(p),
    openPath: async (p) => (o.test ? "" : shell.openPath(p)),
  });
  return {
    extensionState: async (): Promise<ExtensionInfo> => {
      const [found, system] = await Promise.all([detectBrowsers(), defaultBrowserId()]);
      const browsers = found.map(({ id, name }) => ({ id, name }));
      return {
        ready: !!done,
        folder: done?.dir ?? null,
        failed: done?.failed ?? false,
        browsers,
        selected: pickBrowser(found, ctx.config.extensionBrowser, system),
        connected: connected(),
        ...(done && { statuses: browserStatuses({ browsers, clients: ctx.state.pairing.clients, bundled: getOnDiskVersion() ?? null, now: Date.now(), folderUpdatedMs: done.updatedMs ?? null }) }),
        ...(done?.stale && { stale: done.stale }),
      };
    },
    openExtensionsPage: async (id: string): Promise<ExtensionOpen> => {
      const launch = o.test ? async () => true : launchDetached;
      const r = await openExtensionsPage(id, { detect: () => detectBrowsers(), launch });
      if (r.ok && r.browser && ctx.config.extensionBrowser !== r.browser) {
        ctx.config.extensionBrowser = r.browser;
        ctx.saveConfig();
      }
      return r.ok ? { ok: true } : r;
    },
    copyExtensionPath: actions.copy,
    showExtensionFolder: actions.show,
  };
}
