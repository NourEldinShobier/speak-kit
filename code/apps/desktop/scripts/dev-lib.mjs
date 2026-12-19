/** Calls `fn` once, `ms` after the last call; fs.watch on Windows reports one save as several events. */
export function debounce(fn, ms) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

/** True for a changed path that can alter the main or preload bundle (source, not tests, build output or installed packages). */
export function triggersRebuild(file) {
  const f = String(file).replaceAll("\\", "/");
  if (/(^|\/)(node_modules|dist)\//.test(f) || /\.test\.tsx?$/.test(f)) return false;
  return /\.(ts|tsx|json|mjs|cjs|js)$/.test(f);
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

/** "isolated" for `--isolated` or SPEAKKIT_DEV_ISOLATED=1 (agents, tests); otherwise the owner's real data. */
export function devMode(argv, env) {
  return argv.includes("--isolated") || env.SPEAKKIT_DEV_ISOLATED === "1" ? "isolated" : "real";
}

/** The folder the installed app uses (main/index.ts sets it explicitly, independent of the app name). */
export const realDataDir = (appData) => `${appData.replace(/[\\/]+$/, "")}${appData.includes("\\") ? "\\" : "/"}@speakkit${appData.includes("\\") ? "\\" : "/"}desktop`;

/** Why a real-data launch must not start, or null. `instancePid` is the pid in the data folder's instance.json; `portOpen` whether 47615 accepts connections. */
export function busyReason({ instancePid, isAlive, portOpen }) {
  if (instancePid && isAlive(instancePid)) return `Speak Kit is already running (pid ${instancePid}). Close it, or run pnpm dev --isolated`;
  if (portOpen) return "Speak Kit is already running (port 47615 is in use). Close it, or run pnpm dev --isolated";
  return null;
}

/** Top-level settings/state files worth a one-time backup: small JSON, not the runtime lock or the dev window file. */
export const backupFiles = (names) => names.filter((n) => /\.json$/i.test(n) && !["instance.json", "dev-window-state.json"].includes(n));

/** Backup only when none exists yet (`existing` = sibling folder names). */
export const needsBackup = (existing) => !existing.some((n) => n.startsWith("SpeakKit-backup-"));

/** The pid recorded in instance.json, or undefined for anything unreadable. */
export function readPid(text) {
  const pid = Number(/"pid"\s*:\s*(\d+)/.exec(text)?.[1]);
  return pid > 0 ? pid : undefined;
}
