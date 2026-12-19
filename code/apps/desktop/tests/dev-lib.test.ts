import { describe, expect, it, vi } from "vite-plus/test";
// @ts-expect-error plain ESM script without types
import { backupFiles, busyReason, classifyChanges, debounce, devDataDir, devMode, needsBackup, readPid, realDataDir, restartReason, runStartLine, sessionRunId, sharedModelsDir, triggersRebuild, waitForExit } from "../scripts/dev-lib.mjs";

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
  it("realDataDir is the installed app's @speakkit/desktop folder", () => {
    expect(realDataDir("C:\\Users\\a\\AppData\\Roaming")).toBe("C:\\Users\\a\\AppData\\Roaming\\@speakkit\\desktop");
    expect(realDataDir("/home/a/.config/")).toBe("/home/a/.config/@speakkit/desktop");
  });
  it("sharedModelsDir sits in the main checkout's tmp, SPEAKKIT_MODELS_DIR wins", () => {
    expect(sharedModelsDir("/main/.git", {}).replaceAll("\\", "/")).toBe("/main/tmp/shared-models");
    expect(sharedModelsDir("/main/.git", { SPEAKKIT_MODELS_DIR: "/m" })).toBe("/m");
  });

  it("devDataDir picks tmp/dev-data when isolated, else the real folder", () => {
    expect(devDataDir("isolated", "/r", {}).replaceAll("\\", "/")).toBe("/r/tmp/dev-data");
    expect(devDataDir("real", "/r", {})).toMatch(/[\\/]@speakkit[\\/]desktop$/);
  });
});

describe("busyReason", () => {
  it("refuses on a live instance pid, then on an open port, else allows", () => {
    expect(busyReason({ instancePid: 42, isAlive: () => true, portOpen: false })).toContain("(pid 42)");
    expect(busyReason({ instancePid: 42, isAlive: () => false, portOpen: true })).toContain("47615");
    expect(busyReason({ instancePid: 42, isAlive: () => false, portOpen: false })).toBeNull();
    expect(busyReason({ instancePid: undefined, isAlive: () => true, portOpen: false })).toBeNull();
  });
});

describe("backup", () => {
  it("backs up only top-level settings JSON, and only once", () => {
    expect(backupFiles(["config.json", "instance.json", "dev-window-state.json", "main.log", "models", "x.JSON"])).toEqual(["config.json", "x.JSON"]);
    expect(needsBackup(["desktop", "SpeakKit-backup-2026-12-19"])).toBe(false);
    expect(needsBackup(["desktop"])).toBe(true);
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
