import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Calls `fn` once, `ms` after the last call; fs.watch on Windows reports one save as several events. */
export function debounce(fn, ms) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

const IGNORED_DIRS = new Set(["node_modules", "dist", ".git"]);

/** True for a changed path that can alter the main or preload bundle (source, not tests, build output or installed packages). */
export function triggersRebuild(file) {
  const f = String(file).replaceAll("\\", "/");
  if (/(^|\/)(node_modules|dist|\.git)\//.test(f) || /\.test\.tsx?$/.test(f)) return false;
  return /\.(ts|tsx|json|mjs|cjs|js)$/.test(f);
}

/**
 * Remembers a content hash per key. `changed(key, content)` is true only when the content differs from the last seen one
 * (content null = file gone, counts as a change once). Windows fs.watch also fires for reads and identical rewrites; those are dropped here.
 */
export function createContentGate() {
  const seen = new Map();
  const hash = (c) => (c == null ? null : createHash("sha256").update(c).digest("hex"));
  return {
    set: (key, content) => void (content !== undefined && seen.set(key, hash(content))),
    changed(key, content) {
      if (content === undefined) return false; // unreadable right now (locked, mid-write): keep the baseline, drop the event
      const h = hash(content);
      if (seen.get(key) === h && seen.has(key)) return false;
      seen.set(key, h);
      return true;
    },
  };
}

/** File bytes; null when the file is gone (ENOENT); undefined on any other error (EBUSY/EPERM from a scanner or editor), which the gate ignores. */
export function readFileState(file) {
  try {
    return readFileSync(file);
  } catch (e) {
    return e?.code === "ENOENT" ? null : undefined;
  }
}

/** Gate key for a watched file: "<label>/<forward-slash path>". */
const gateKey = (label, rel) => `${label}/${String(rel).replaceAll("\\", "/")}`;

/** Records the content of every rebuild-relevant source file under `dir` (skips node_modules, dist, .git, tests). */
export function scanSources(gate, label, dir, read = readFileState, rel = "") {
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) {
      if (!IGNORED_DIRS.has(e.name)) scanSources(gate, label, dir, read, r);
    } else if (triggersRebuild(r)) gate.set(gateKey(label, r), read(path.join(dir, r)));
  }
}

/** The watcher's decision: true only when `file` (relative to `dir`) is a source file whose content really changed. */
export function shouldRestart(gate, label, dir, file, read = readFileState) {
  if (!file || !triggersRebuild(file)) return false;
  return gate.changed(gateKey(label, file), read(path.join(dir, file)));
}

/** A preload-only change reloads the windows; anything else (main, shared, packages) needs a new process. Paths start with the watched folder's label. */
export function classifyChanges(paths) {
  const list = [...paths].map((p) => String(p).replaceAll("\\", "/"));
  return list.length > 0 && list.every((p) => p.startsWith("preload/")) ? "reload" : "restart";
}

/** Polls until `isAlive()` is false; resolves true then, or false once `timeoutMs` passed. */
export async function waitForExit({ isAlive, timeoutMs = 5000, intervalMs = 50, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  for (let waited = 0; isAlive(); waited += intervalMs) {
    if (waited >= timeoutMs) return false;
    await sleep(intervalMs);
  }
  return true;
}

/** "isolated" for `--isolated` or SPEAKKIT_DEV_ISOLATED=1 (agents, tests); otherwise the owner's own dev data folder. */
export function devMode(argv, env) {
  return argv.includes("--isolated") || env.SPEAKKIT_DEV_ISOLATED === "1" ? "isolated" : "real";
}

/** Loopback ports of the dev app: the default run, and isolated runs. The installed app keeps 47615 (DEFAULT_PORT in @speakkit/protocol; the extension probes DEV_PORT there too). */
export const DEV_PORT = 47625;
export const ISOLATED_PORT = 47700;
export const INSTALLED_PORT = 47615;

/** The data folder for a mode: tmp/dev-data when isolated, else <appData>/@speakkit/desktop-dev (the same folder an unpackaged app picks by itself, src/main/user-data.ts). Never the installed app's `desktop` folder. Shared by dev.mjs and logs.mjs. */
export function devDataDir(mode, repo, env) {
  if (mode === "isolated") return path.join(repo, "tmp", "dev-data");
  const byPlatform = { win32: env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), darwin: path.join(os.homedir(), "Library", "Application Support") };
  return devAppDataDir(byPlatform[process.platform] ?? env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"));
}

/** One models folder for every isolated run, outside every worktree: <main checkout>/tmp/shared-models. SPEAKKIT_MODELS_DIR wins; `commonDir` is `git rev-parse --git-common-dir` resolved against the worktree. */
export const sharedModelsDir = (commonDir, env) => env.SPEAKKIT_MODELS_DIR || path.join(path.dirname(commonDir), "tmp", "shared-models");

/** The dev app's own folder: <appData>/@speakkit/desktop-dev. */
export const devAppDataDir = (appData) => {
  const sep = appData.includes("\\") ? "\\" : "/";
  return `${appData.replace(/[\\/]+$/, "")}${sep}@speakkit${sep}desktop-dev`;
};

/** The env a dev Electron gets. Isolated: own data, port and models. Default: own data folder (desktop-dev) and port; models are the app's choice (it reads the installed app's folder read-only, or SPEAKKIT_MODELS_DIR if set, which the app also marks read-only when it points there). */
export function devAppEnv({ mode, base, userData, port, modelsDir }) {
  const env = { ...base };
  if (mode === "isolated") return Object.assign(env, { SPEAKKIT_USER_DATA: userData, SPEAKKIT_PORT: String(port), SPEAKKIT_MODELS_DIR: modelsDir });
  delete env.SPEAKKIT_USER_DATA; // the app's unpackaged default is exactly devDataDir("real")
  env.SPEAKKIT_PORT = String(port);
  return env;
}

/** Why a launch must not start, or null: this dev data folder is held by a live process, or the dev port is taken. `instancePid` is the pid in the data folder's instance.json. */
export function busyReason({ instancePid, isAlive, portOpen, port = DEV_PORT }) {
  if (instancePid && isAlive(instancePid)) return `Speak Kit dev is already running (pid ${instancePid}). Close it, or run pnpm dev --isolated`;
  if (portOpen) return `Speak Kit dev is already running (port ${port} is in use). Close it, or run pnpm dev --isolated`;
  return null;
}

/** A plain notice for the dev console when the installed app runs too (its port answers): both register the same global hotkeys and the second one to start loses them. null otherwise. */
export const hotkeyNotice = (installedPortOpen) =>
  installedPortOpen
    ? "The installed Speak Kit is running too. Both use the same hotkeys: the one that started first keeps them, and this dev app lists the ones it could not get under Settings > Shortcuts. Close one of them, or change a dev hotkey there."
    : null;

/** The pid recorded in instance.json, or undefined for anything unreadable. */
export function readPid(text) {
  const pid = Number(/"pid"\s*:\s*(\d+)/.exec(text)?.[1]);
  return pid > 0 ? pid : undefined;
}

/** The id of one `pnpm dev` session; the app names its run file `run-<id>.ndjson` after it (src/main/log-files.ts). */
export const sessionRunId = (now = new Date()) => now.toISOString().replace(/[:.]/g, "-");

/** Why Electron restarts: the first changed file and how many more changed with it. */
export function restartReason(changed) {
  const list = [...changed];
  return list.length === 0 ? "rebuild" : `changed ${list[0]}${list.length > 1 ? ` (+${list.length - 1})` : ""}`;
}

/** The `run.start` line the runner writes into the run file before each Electron (re)start (same record shape as src/shared/log-record.ts). */
export function runStartLine({ id, restarts, reason, now = new Date() }) {
  return JSON.stringify({ ts: now.toISOString(), level: "info", proc: "main", evt: "run.start", ctx: { run: id, restarts, reason } });
}
