// `pnpm dev`: Vite dev server (React Fast Refresh) for the renderer; main and preload rebuild and Electron restarts on change.
// Everything runs on its own data folder and ports, so the installed app's data, port 47615 and speakkit:// registration stay untouched.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, watch } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite-plus";
import { nodeBuild } from "../node-build.ts";
import { classifyChanges, debounce, restartReason, runStartLine, sessionRunId, triggersRebuild, waitForExit } from "./dev-lib.mjs";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(desktop, "../../..");
const DEV_PORT = 5273;
const APP_PORT = "47700";
const DEBUG_PORT = 9333;
const userData = path.join(repo, "tmp", "dev-data");
// One id per dev session: every Electron start of it appends to the same logs/run-<id>.ndjson, so `pnpm logs` shows the restarts in one file.
const RUN_ID = sessionRunId();
let starts = 0;
const watched = [
  ["main", path.join(desktop, "src/main")],
  ["preload", path.join(desktop, "src/preload")],
  ["shared", path.join(desktop, "src/shared")],
  ["packages", path.resolve(desktop, "../../packages")],
];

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
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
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
  const env = { ...process.env, SPEAKKIT_DEV_URL: `http://localhost:${DEV_PORT}`, SPEAKKIT_USER_DATA: userData, SPEAKKIT_PORT: APP_PORT, SPEAKKIT_RUN_ID: RUN_ID };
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
    if (!file || !triggersRebuild(file)) return;
    pending.add(`${label}/${file}`);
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
console.log(`[dev] renderer http://localhost:${DEV_PORT}, app data ${userData}, app port ${APP_PORT}`);
