import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_PORT, DEV_PORT as ProtocolDevPort } from "@speakkit/protocol";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  busyReason,
  classifyChanges,
  createContentGate,
  debounce,
  DEV_PORT,
  devAppEnv,
  devAppDataDir,
  devDataDir,
  devMode,
  hotkeyNotice,
  INSTALLED_PORT,
  readPid,
  restartReason,
  runStartLine,
  scanSources,
  sessionRunId,
  shouldRestart,
  sharedModelsDir,
  triggersRebuild,
  waitForExit,
  // @ts-expect-error plain ESM script without types
} from "../scripts/dev-lib.mjs";

describe("debounce", () => {
  it("runs once, 300 ms after the last of several calls", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const call = debounce(fn, 300);
    call();
    vi.advanceTimersByTime(200);
    call();
    vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("triggersRebuild", () => {
  it("accepts source files with either slash", () => {
    expect(triggersRebuild("main\\index.ts")).toBe(true);
    expect(triggersRebuild("protocol/src/schema.ts")).toBe(true);
  });

  it("ignores tests, installed packages, build output and other files", () => {
    expect(triggersRebuild("main/index.test.ts")).toBe(false);
    expect(triggersRebuild("engine/node_modules/x/index.js")).toBe(false);
    expect(triggersRebuild("server/dist/index.js")).toBe(false);
    expect(triggersRebuild("notes.md")).toBe(false);
  });
});

describe("classifyChanges", () => {
  it("reloads for preload-only changes, with either slash", () => {
    expect(classifyChanges(["preload/index.ts", "preload\\platform-attr.ts"])).toBe("reload");
  });

  it("restarts when anything else changed too, or nothing is known", () => {
    expect(classifyChanges(["preload/index.ts", "main/index.ts"])).toBe("restart");
    expect(classifyChanges(["shared/ipc.ts"])).toBe("restart");
    expect(classifyChanges(["packages/protocol/src/a.ts"])).toBe("restart");
    expect(classifyChanges([])).toBe("restart");
  });
});

describe("waitForExit", () => {
  it("resolves true once the process is gone", async () => {
    let alive = 3;
    const sleep = vi.fn(async () => void alive--);
    expect(await waitForExit({ isAlive: () => alive > 0, sleep })).toBe(true);
    expect(sleep).toHaveBeenCalledTimes(3);
  });

  it("resolves false after the timeout", async () => {
    const sleep = vi.fn(async () => {});
    expect(await waitForExit({ isAlive: () => true, timeoutMs: 200, intervalMs: 50, sleep })).toBe(false);
    expect(sleep).toHaveBeenCalledTimes(4);
  });
});

describe("devMode", () => {
  it("defaults to real data; --isolated or SPEAKKIT_DEV_ISOLATED=1 isolates", () => {
    expect(devMode([], {})).toBe("real");
    expect(devMode(["--isolated"], {})).toBe("isolated");
    expect(devMode([], { SPEAKKIT_DEV_ISOLATED: "1" })).toBe("isolated");
    expect(devMode([], { SPEAKKIT_DEV_ISOLATED: "0" })).toBe("real");
  });
  it("devAppDataDir is the dev app's own desktop-dev folder, never the installed desktop one", () => {
    expect(devAppDataDir("C:\\Users\\a\\AppData\\Roaming")).toBe("C:\\Users\\a\\AppData\\Roaming\\@speakkit\\desktop-dev");
    expect(devAppDataDir("/home/a/.config/")).toBe("/home/a/.config/@speakkit/desktop-dev");
  });
  it("the dev port matches @speakkit/protocol and differs from the installed one", () => {
    expect(DEV_PORT).toBe(ProtocolDevPort);
    expect(INSTALLED_PORT).toBe(DEFAULT_PORT);
    expect(DEV_PORT).not.toBe(INSTALLED_PORT);
  });
  it("sharedModelsDir sits in the main checkout's tmp, SPEAKKIT_MODELS_DIR wins", () => {
    expect(sharedModelsDir("/main/.git", {}).replaceAll("\\", "/")).toBe("/main/tmp/shared-models");
    expect(sharedModelsDir("/main/.git", { SPEAKKIT_MODELS_DIR: "/m" })).toBe("/m");
  });

  it("devDataDir picks tmp/dev-data when isolated, else desktop-dev (never the installed desktop folder)", () => {
    expect(devDataDir("isolated", "/r", {}).replaceAll("\\", "/")).toBe("/r/tmp/dev-data");
    expect(devDataDir("real", "/r", {})).toMatch(/[\\/]@speakkit[\\/]desktop-dev$/);
    expect(devDataDir("real", "/r", { APPDATA: "C:\\A", XDG_CONFIG_HOME: "/x" })).not.toMatch(/desktop$/);
  });
});

describe("busyReason", () => {
  it("refuses on a live instance pid, then on an open dev port, else allows", () => {
    expect(busyReason({ instancePid: 42, isAlive: () => true, portOpen: false })).toContain("(pid 42)");
    expect(busyReason({ instancePid: 42, isAlive: () => false, portOpen: true })).toContain(String(DEV_PORT));
    expect(busyReason({ instancePid: 42, isAlive: () => false, portOpen: false })).toBeNull();
    expect(busyReason({ instancePid: undefined, isAlive: () => true, portOpen: false })).toBeNull();
  });
});

describe("devAppEnv", () => {
  const base = { PATH: "p", SPEAKKIT_USER_DATA: "installed", SPEAKKIT_PORT: "1" };
  it("isolated: own data, port and models", () => {
    expect(devAppEnv({ mode: "isolated", base, userData: "u", port: 47700, modelsDir: "m" })).toMatchObject({ SPEAKKIT_USER_DATA: "u", SPEAKKIT_PORT: "47700", SPEAKKIT_MODELS_DIR: "m" });
  });
  it("default: no data override (the app picks desktop-dev), the dev port, and a caller's SPEAKKIT_MODELS_DIR kept so the app's read-only guard sees it", () => {
    const e = devAppEnv({ mode: "real", base: { ...base, SPEAKKIT_MODELS_DIR: "mm" }, userData: "u", port: DEV_PORT, modelsDir: "m" });
    expect(e.SPEAKKIT_USER_DATA).toBeUndefined();
    expect(e.SPEAKKIT_PORT).toBe(String(DEV_PORT));
    expect(e.SPEAKKIT_MODELS_DIR).toBe("mm");
    expect(devAppEnv({ mode: "real", base, userData: "u", port: DEV_PORT, modelsDir: "m" }).SPEAKKIT_MODELS_DIR).toBeUndefined();
  });
});

describe("hotkeyNotice", () => {
  it("warns in plain words only when the installed app answers", () => {
    expect(hotkeyNotice(true)).toContain("hotkeys");
    expect(hotkeyNotice(true)).toContain("Settings > Shortcuts");
    expect(hotkeyNotice(false)).toBeNull();
  });
});

describe("readPid", () => {
  it("reads the pid from instance.json and ignores garbage", () => {
    expect(readPid('{"version":"1.0.0","pid":4242}')).toBe(4242);
    expect(readPid("")).toBeUndefined();
    expect(readPid("{oops")).toBeUndefined();
  });
});

describe("run.start", () => {
  it("names the session after the start time, safe for a file name", () => {
    expect(sessionRunId(new Date("2026-01-02T03:04:05.678Z"))).toBe("2026-01-02T03-04-05-678Z");
  });
  it("says why Electron restarts", () => {
    expect(restartReason([])).toBe("rebuild");
    expect(restartReason(["main/a.ts"])).toBe("changed main/a.ts");
    expect(restartReason(["main/a.ts", "shared/b.ts", "packages/c.ts"])).toBe("changed main/a.ts (+2)");
  });
  it("writes one record line with the restart count and reason", () => {
    const line = runStartLine({ id: "r1", restarts: 2, reason: "changed main/a.ts", now: new Date("2026-01-02T03:04:05.000Z") });
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({ ts: "2026-01-02T03:04:05.000Z", level: "info", proc: "main", evt: "run.start", ctx: { run: "r1", restarts: 2, reason: "changed main/a.ts" } });
  });
});

describe("createContentGate", () => {
  it("drops events whose content is unchanged since the baseline (reads, identical rewrites)", () => {
    const gate = createContentGate();
    gate.set("main/a.ts", "x");
    expect(gate.changed("main/a.ts", "x")).toBe(false);
    expect(gate.changed("main/a.ts", Buffer.from("x"))).toBe(false);
  });

  it("reports a real edit once, then drops the repeat events of the same save", () => {
    const gate = createContentGate();
    gate.set("main/a.ts", "x");
    expect(gate.changed("main/a.ts", "y")).toBe(true);
    expect(gate.changed("main/a.ts", "y")).toBe(false);
  });

  it("treats a new file and a deleted file as one change each", () => {
    const gate = createContentGate();
    expect(gate.changed("main/new.ts", "x")).toBe(true);
    gate.set("main/gone.ts", "x");
    expect(gate.changed("main/gone.ts", null)).toBe(true);
    expect(gate.changed("main/gone.ts", null)).toBe(false);
  });
});

describe("watcher restart decision", () => {
  const setup = () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "dev-watch-"));
    mkdirSync(path.join(dir, "sub"));
    mkdirSync(path.join(dir, "node_modules"));
    writeFileSync(path.join(dir, "a.ts"), "a");
    writeFileSync(path.join(dir, "sub", "b.ts"), "b");
    writeFileSync(path.join(dir, "node_modules", "x.ts"), "x");
    writeFileSync(path.join(dir, "a.test.ts"), "t");
    const gate = createContentGate();
    scanSources(gate, "main", dir);
    return { dir, gate };
  };

  it("reading files or rewriting identical content never restarts", () => {
    const { dir, gate } = setup();
    for (const f of ["a.ts", "sub\\b.ts", "sub/b.ts"]) {
      readFileSync(path.join(dir, f.replaceAll("\\", "/")));
      expect(shouldRestart(gate, "main", dir, f)).toBe(false);
    }
    writeFileSync(path.join(dir, "a.ts"), "a");
    expect(shouldRestart(gate, "main", dir, "a.ts")).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it("one edit restarts once; new and deleted files once each", () => {
    const { dir, gate } = setup();
    writeFileSync(path.join(dir, "a.ts"), "a2");
    expect(shouldRestart(gate, "main", dir, "a.ts")).toBe(true);
    expect(shouldRestart(gate, "main", dir, "a.ts")).toBe(false);
    writeFileSync(path.join(dir, "new.ts"), "n");
    expect(shouldRestart(gate, "main", dir, "new.ts")).toBe(true);
    rmSync(path.join(dir, "sub", "b.ts"));
    expect(shouldRestart(gate, "main", dir, "sub\\b.ts")).toBe(true);
    expect(shouldRestart(gate, "main", dir, "sub\\b.ts")).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it("ignores node_modules, tests and non-source files", () => {
    const { dir, gate } = setup();
    writeFileSync(path.join(dir, "node_modules", "x.ts"), "x2");
    writeFileSync(path.join(dir, "a.test.ts"), "t2");
    expect(shouldRestart(gate, "main", dir, "node_modules/x.ts")).toBe(false);
    expect(shouldRestart(gate, "main", dir, "a.test.ts")).toBe(false);
    expect(shouldRestart(gate, "main", dir, "readme.md")).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it("a transient read error neither restarts nor loses the baseline", () => {
    const { dir, gate } = setup();
    expect(shouldRestart(gate, "main", dir, "a.ts", () => undefined)).toBe(false);
    expect(shouldRestart(gate, "main", dir, "a.ts")).toBe(false);
    rmSync(dir, { recursive: true });
  });
});
