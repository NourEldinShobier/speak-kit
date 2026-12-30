import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, vi } from "vite-plus/test";

const here = path.dirname(fileURLToPath(import.meta.url));
export const appDir = path.resolve(here, "..");
// Playwright lives in the e2e workspace package; desktop does not depend on it.
const e2eRequire = createRequire(path.resolve(appDir, "../../e2e/package.json"));
export const { _electron } = e2eRequire("@playwright/test") as typeof import("@playwright/test");
export const electronPath = createRequire(path.join(appDir, "package.json"))("electron") as string;

// The root `vp test run` does not read this package's vite config: say here what starting a whole Electron app (and what follows) needs.
// The e2e specs import this file too, outside vitest.
if (process.env.VITEST) vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

// Test files run in parallel workers. Each worker gets its own block of ports, below the Windows dynamic range (49152 and up): a port taken
// by another file's app makes the app move to the next one, and the test would talk to that other server.
const PORTS_PER_WORKER = 30;
// SPEAKKIT_TEST_PORT_OFFSET moves the whole block (a multiple of 30) so two checkouts can run their desktop tests at the same time.
const portBase = 48100 + Number(process.env.SPEAKKIT_TEST_PORT_OFFSET ?? 0) + Number(process.env.VITEST_POOL_ID ?? 0) * PORTS_PER_WORKER;
let portsGiven = 0;
export const freePort = () => portBase + (portsGiven++ % PORTS_PER_WORKER);

/** Windows can keep a file open for a moment after its process is gone (antivirus, a child process): retry EPERM/EBUSY. A directory left in temp is harmless. */
export const removeDir = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});

/** Electron opens a native error dialog for a missing main file: fail before it starts, with no window. */
export function assertBuilt(dir: string) {
  const main = path.resolve(dir, (JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { main: string }).main);
  if (!existsSync(main)) throw new Error(`Desktop app not built: run \`pnpm --filter ./apps/desktop build\` first (missing ${main})`);
}

/**
 * Test files whose windows stay visible because they prove focus, foreground, window position or real key handling. Every other file runs its windows
 * transparent, inactive and off the taskbar (main/secure-window.ts, switched on by SPEAKKIT_HIDE_WINDOWS). SHOW_TEST_WINDOWS=1 shows all of them for debugging.
 * dictation-os.test.ts starts its own Electron processes (real key hook, injected keys, foreground control), so the harness never hides them.
 */
export const VISIBLE_TEST_FILES = ["dictation-os.test.ts"];
const keepVisible = () => VISIBLE_TEST_FILES.some((f) => (expect.getState().testPath ?? "").endsWith(f));

export interface Launched {
  app: import("@playwright/test").ElectronApplication;
  page: import("@playwright/test").Page;
  userData: string;
  port: number;
  cleanup(): Promise<void>;
}

export async function launch(opts: { env?: Record<string, string>; config?: object; userData?: string; port?: number; args?: string[] } = {}): Promise<Launched> {
  assertBuilt(appDir);
  const userData = opts.userData ?? mkdtempSync(path.join(tmpdir(), "speakkit-desktop-"));
  if (opts.config) writeFileSync(path.join(userData, "config.json"), JSON.stringify(opts.config));
  const port = opts.port ?? freePort();
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "ELECTRON_RUN_AS_NODE") env[k] = v;
  Object.assign(env, {
    SPEAKKIT_ENGINE: "fake",
    SPEAKKIT_USER_DATA: userData,
    SPEAKKIT_PORT: String(port),
    SPEAKKIT_QUIET_NOTIFY: "1",
    ...(keepVisible() ? {} : { SPEAKKIT_HIDE_WINDOWS: "1" }),
    ...opts.env,
  });
  const app = await _electron.launch({ executablePath: electronPath, args: [appDir, ...(opts.args ?? [])], env });
  // Taken now: a test that quits the app itself leaves a closed ElectronApplication, whose process() throws.
  const proc = app.process();
  const page = await app.firstWindow();
  // The app opens on Home; most tests start from the Library.
  const config = opts.config as { setupDone?: boolean; language?: string } | undefined;
  if (config?.setupDone && !config.language)
    await page
      .getByRole("link", { name: "Library", exact: true })
      .click({ timeout: 10_000 })
      .catch(() => {});
  // The app window opens at 1280x800 unless the screen's work area is smaller (a hosted runner is 1024x768): it is then clamped to the screen
  // and the layout shrinks to the screen. Resizing after it opened is not clamped. The setup window is not resizable and fits any screen.
  await app.evaluate(({ BrowserWindow }) => {
    // Hidden helper pages (recorder, audio) open after the app window and are listed first: pick the app window by its page.
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith("/index.html")) ?? BrowserWindow.getAllWindows()[0]!;
    if (w.isResizable()) w.setContentSize(1280, 800);
  });
  return {
    app,
    page,
    userData,
    port,
    cleanup: async () => {
      await endApp(app, proc, port);
      if (!opts.userData) await removeDir(userData);
    },
  };
}

/** On Windows Playwright starts Electron through cmd.exe: killing only that process leaves the app running and holding its userData. */
const killTree = (proc: { pid?: number | undefined; kill(): unknown }) => {
  if (process.platform === "win32" && proc.pid) {
    try {
      execFileSync("taskkill", ["/pid", String(proc.pid), "/t", "/f"], { stdio: "ignore" });
      return;
    } catch {
      /* already gone */
    }
  }
  proc.kill();
};

/** Closes the app, or ends its process when the quit does not finish in time, so a stuck quit cannot hold the next test for a hook timeout. An app that is already closed is fine. */
export const endApp = async (app: { close(): Promise<void> }, proc: { pid?: number | undefined; kill(): unknown }, port: number, waitMs = 20_000) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const closed = await Promise.race([
    app.close().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((r) => (timer = setTimeout(() => r(false), waitMs))),
  ]);
  clearTimeout(timer);
  if (!closed) {
    console.warn(`the app did not quit within ${waitMs / 1000} s (port ${port}): ended it`);
    killTree(proc);
  }
};

/** Runs `fn` in the main process on the app window: `getAllWindows()[0]` can be a hidden helper page (recorder, audio) that opened later. `fn` must not use outside variables. */
export const onMain = async <R>(l: { app: import("@playwright/test").ElectronApplication }, fn: (w: import("electron").BrowserWindow) => R) => {
  const appWindow = await l.app.evaluateHandle(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith("/index.html"))!);
  try {
    return await appWindow.evaluate(fn);
  } finally {
    await appWindow.dispose();
  }
};

export const health = (port: number) => fetch(`http://127.0.0.1:${port}/v1/health`).then((r) => r.json() as Promise<{ app: string; engine: { state: string } }>);

/** Releases the voice engine as the idle timer does (the app loads it at startup), once it is ready and idle. Needs SPEAKKIT_TEST. */
export const unloadEngine = (l: Launched) =>
  expect.poll(() => l.app.evaluate(() => (globalThis as unknown as { __speakkit: { unloadEngine(): Promise<boolean> } }).__speakkit.unloadEngine()), { timeout: 20_000 }).toBe(true);
