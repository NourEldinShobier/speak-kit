// `pnpm dev`: Vite dev server (React Fast Refresh) for the renderer; main and preload rebuild and Electron restarts on change.
// Default: the owner's real data folder and port 47615 (one app, the dev one). `--isolated` (or SPEAKKIT_DEV_ISOLATED=1, for agents and tests)
// uses tmp/dev-data and port 47700 instead. Real mode refuses to start while another copy holds the data folder or the port; it never kills it.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite-plus";
import { nodeBuild } from "../node-build.ts";
import { backupFiles, busyReason, classifyChanges, createContentGate, debounce, devDataDir, devMode, needsBackup, readPid, restartReason, runStartLine, scanSources, sessionRunId, sharedModelsDir, shouldRestart, waitForExit } from "./dev-lib.mjs";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(desktop, "../../..");
const DEV_PORT = 5273;
const DEBUG_PORT = 9333; // both modes, so `pnpm shot` finds whichever dev run is active
const mode = devMode(process.argv.slice(2), process.env);
const userData = devDataDir(mode, repo, process.env);
// Isolated runs share one models folder so a new worktree never re-downloads GB of models.
const gitCommon = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: repo, encoding: "utf8" }).stdout.trim();
const modelsDir = sharedModelsDir(path.resolve(repo, gitCommon || ".git"), process.env);
const APP_PORT = mode === "isolated" ? "47700" : "47615";
console.log(`[dev] ${mode === "isolated" ? "isolated" : "real data"} mode, data folder ${userData}, app port ${APP_PORT}`);

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const portOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });
if (mode === "real") {
  const lockFile = path.join(userData, "instance.json");
  const instancePid = existsSync(lockFile) ? readPid(readFileSync(lockFile, "utf8")) : undefined;
  const reason = busyReason({ instancePid, isAlive: alive, portOpen: await portOpen(Number(APP_PORT)) });
  if (reason) {
    console.error(`[dev] ${reason}`);
    process.exit(1);
  }
  // One-time safety copy of the settings/state JSON (not models, not logs); a dev build may be unstable. Contents are never printed.
  const parent = path.dirname(userData);
  if (existsSync(userData) && needsBackup(readdirSync(parent))) {
    const dest = path.join(parent, `SpeakKit-backup-${new Date().toISOString().slice(0, 10)}`);
    mkdirSync(dest, { recursive: true });
    const files = backupFiles(readdirSync(userData)).filter((n) => statSync(path.join(userData, n)).isFile());
    for (const n of files) copyFileSync(path.join(userData, n), path.join(dest, n));
    console.log(`[dev] first real-data run: copied ${files.length} settings file(s) to ${dest}`);
  }
}
// One id per dev session: every Electron start of it appends to the same logs/run-<id>.ndjson, so `pnpm logs` shows the restarts in one file.
const RUN_ID = sessionRunId();
let starts = 0;
const watched = [
  ["main", path.join(desktop, "src/main")],
  ["preload", path.join(desktop, "src/preload")],
  ["shared", path.join(desktop, "src/shared")],
  // shortcut: packages and their src dirs are listed once at startup; a package added later needs a dev restart. Files outside src (package.json, tsconfig) do not trigger.
  // Only each package's src: its node_modules, dist and caches never feed the main bundle.
  ...readdirSync(path.resolve(desktop, "../../packages"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.resolve(desktop, "../../packages", d.name, "src")))
    .map((d) => [`packages/${d.name}`, path.resolve(desktop, "../../packages", d.name, "src")]),
];
// shortcut: each event reads and hashes the whole file synchronously (no mtime/size precheck); fine for source files.
// Baseline of every watched source file, so a read or an identical rewrite (both fire fs.watch on Windows) is not a change.
const gate = createContentGate();
for (const [label, dir] of watched) scanSources(gate, label, dir);

const buildPreload = () => nodeBuild("src/preload/index.ts", "dist/preload", "cjs", "index.cjs");
const buildProcesses = async () => {
  await nodeBuild("src/main/index.ts", "dist/main", "es", "index.js");
  await nodeBuild("src/main/export/mp3-worker.ts", "dist/main", "es", "mp3-worker.js", { empty: false });
  await nodeBuild("src/main/library/parse/worker.ts", "dist/main", "es", "parse-worker.js", { empty: false });
  await buildPreload();
};

const server = await createServer({ root: path.join(desktop, "src/renderer"), configFile: path.join(desktop, "vite.config.ts"), server: { host: "localhost", port: DEV_PORT, strictPort: true } });
await server.listen();
await buildProcesses();
mkdirSync(userData, { recursive: true });

let child;
const stopElectron = async () => {
  if (!child?.pid) return;
  const pid = child.pid;
  child = undefined; // the exit handler below must not end the session
  // Only the process we started (and its children), by pid.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(pid);
  // The single-instance lock lives in the data folder: the next copy must not start before this one is gone.
  const gone = await waitForExit({ isAlive: () => alive(pid), timeoutMs: 5000 });
  console.log(gone ? `[dev] previous Electron (pid ${pid}) exited` : `[dev] previous Electron (pid ${pid}) still alive after 5 s, starting the next copy anyway`);
};
const startElectron = (reason = "first start") => {
  mkdirSync(path.join(userData, "logs"), { recursive: true });
  appendFileSync(path.join(userData, "logs", `run-${RUN_ID}.ndjson`), `${runStartLine({ id: RUN_ID, restarts: starts++, reason })}\n`);
  const exe = createRequire(import.meta.url)("electron");
  const env = { ...process.env, SPEAKKIT_DEV_URL: `http://localhost:${DEV_PORT}`, SPEAKKIT_RUN_ID: RUN_ID };
  // Real mode sets nothing else: the app resolves its normal data folder, models folder and port by itself.
  if (mode === "isolated") Object.assign(env, { SPEAKKIT_USER_DATA: userData, SPEAKKIT_PORT: APP_PORT, SPEAKKIT_MODELS_DIR: modelsDir });
  else for (const k of ["SPEAKKIT_USER_DATA", "SPEAKKIT_MODELS_DIR", "SPEAKKIT_PORT"]) delete env[k];
  // The fourth stdio entry is an IPC channel: the runner sends "reload" to the app (dev-state.listenDevReload).
  // Dev only: this runner is the sole place the flag appears, so shipped builds never open a debugging port.
  // Any local process could drive the app through it, hence loopback only (no --remote-debugging-address). `pnpm shot` reads it.
  const c = spawn(exe, [".", `--remote-debugging-port=${DEBUG_PORT}`], { cwd: desktop, env, stdio: ["inherit", "inherit", "inherit", "ipc"] });
  c.on("exit", (code) => {
    if (child === c) process.exit(code ?? 0); // the user closed the app: end the dev session
  });
  child = c;
  console.log(`[dev] Electron started (pid ${c.pid})`);
};

let busy = false;
let again = false;
const pending = new Set();
const rebuild = async () => {
  if (busy) return void (again = true);
  busy = true;
  const changed = [...pending];
  pending.clear();
  try {
    if (classifyChanges(changed) === "reload" && child?.connected) {
      await buildPreload();
      child.send("reload");
    } else {
      await buildProcesses();
      await stopElectron();
      startElectron(restartReason(changed));
    }
  } catch (e) {
    console.error("[dev] rebuild failed, keeping the running app:", e instanceof Error ? e.message : e);
  } finally {
    busy = false;
    if (again) {
      again = false;
      void rebuild();
    }
  }
};
const onChange = debounce(() => void rebuild(), 300);
const watchers = watched.map(([label, dir]) =>
  watch(dir, { recursive: true }, (_event, file) => {
    if (!shouldRestart(gate, label, dir, file)) return;
    pending.add(`${label}/${file.replaceAll("\\", "/")}`);
    onChange();
  }),
);

const shutdown = async () => {
  watchers.forEach((w) => w.close());
  await stopElectron();
  await server.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startElectron();
console.log(`[dev] renderer http://localhost:${DEV_PORT}`);
