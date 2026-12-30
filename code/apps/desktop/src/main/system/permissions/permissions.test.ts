import { describe, expect, it } from "vite-plus/test";
import type { PermissionId, PermissionState } from "../../../shared/permissions/channels";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
import { guideFor, hotkeyPermissionsReady } from "../../../shared/permissions/guide";
import { macAdapter, noPermissionsAdapter, windowsAdapter, type Prefs } from "./adapters";
import { createPermissions, pollWhileVisible, type PermissionsAdapter } from "./service";

const all = (s: PermissionState): Record<PermissionId, PermissionState> => ({ accessibility: s, "input-monitoring": s, microphone: s });

function fakePrefs(over: Partial<{ trusted: boolean; mic: string; askMic: boolean }> = {}) {
  const log: string[] = [];
  const s = { trusted: false, mic: "not-determined", askMic: true, ...over };
  const prefs: Prefs = {
    isTrustedAccessibilityClient(prompt) {
      log.push(`trusted(${prompt})`);
      return s.trusted;
    },
    getMediaAccessStatus: () => s.mic,
    askForMediaAccess: async () => (log.push("askMic"), s.askMic),
  };
  return { prefs, log, s };
}

describe("macOS permissions adapter", () => {
  it("reads each permission from its own source", async () => {
    const { prefs, s } = fakePrefs({ mic: "granted" });
    let input: "granted" | "denied" | "unknown" = "denied";
    const a = macAdapter(prefs, async () => ({ status: () => input, request: () => true }));
    expect(await a.read("microphone")).toBe("granted");
    expect(await a.read("input-monitoring")).toBe("denied");
    input = "unknown";
    expect(await a.read("input-monitoring")).toBe("not-asked");
    expect(await a.read("accessibility")).toBe("not-asked");
    s.trusted = true;
    expect(await a.read("accessibility")).toBe("granted");
  });

  it("maps a status Electron adds later to unknown, never to granted", async () => {
    const { prefs } = fakePrefs({ mic: "something-new" });
    expect(await macAdapter(prefs, async () => ({ status: () => "granted", request: () => true })).read("microphone")).toBe("unknown");
  });

  it("shows the system prompt of each permission", async () => {
    const { prefs, log } = fakePrefs();
    let requested = 0;
    const a = macAdapter(prefs, async () => ({ status: () => "unknown", request: () => (requested++, true) }));
    expect(await a.prompt("accessibility")).toBe(true);
    expect(await a.prompt("microphone")).toBe(true);
    expect(await a.prompt("input-monitoring")).toBe(true);
    expect(log).toEqual(["trusted(true)", "askMic"]);
    expect(requested).toBe(1);
  });

  it("treats Accessibility as refused once the prompt was shown and the app is still not trusted, so the next request opens settings", async () => {
    const { prefs, s } = fakePrefs();
    const a = macAdapter(prefs, async () => ({ status: () => "granted", request: () => true }));
    expect(await a.read("accessibility")).toBe("not-asked");
    await a.prompt("accessibility");
    expect(await a.read("accessibility")).toBe("denied");
    expect(guideFor({ ...all("granted"), accessibility: "denied" }, "dictation").next?.action).toBe("open-settings");
    const opened: string[] = [];
    const p = createPermissions({ adapter: a, openUrl: async (u) => void opened.push(u) });
    await p.request("accessibility");
    expect(opened).toEqual(["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]);
    s.trusted = true;
    expect(await a.read("accessibility")).toBe("granted");
  });

  it("opens the Privacy pane of each permission", () => {
    const a = macAdapter(fakePrefs().prefs, async () => ({ status: () => "granted", request: () => true }));
    expect(["accessibility", "input-monitoring", "microphone"].map((id) => a.settingsUrl(id as PermissionId))).toEqual([
      "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent",
      "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    ]);
  });
});

describe("Windows and other platforms", () => {
  it("has a microphone switch and nothing else", async () => {
    const a = windowsAdapter(fakePrefs({ mic: "denied" }).prefs);
    expect(await a.read("microphone")).toBe("denied");
    expect(await a.read("accessibility")).toBe("not-needed");
    expect(await a.prompt("microphone")).toBe(false);
    expect(a.settingsUrl("microphone")).toBe("ms-settings:privacy-microphone");
    expect(a.settingsUrl("accessibility")).toBeNull();
  });

  it("needs nothing on a system without these permissions", async () => {
    expect(await noPermissionsAdapter.read("microphone")).toBe("not-needed");
    expect(noPermissionsAdapter.settingsUrl("microphone")).toBeNull();
  });
});

function service(states: Partial<Record<PermissionId, PermissionState>>, prompts: PermissionId[] = []) {
  const current = { ...all("granted"), ...states };
  const opened: string[] = [];
  const changes: PermissionsStatus[] = [];
  const adapter: PermissionsAdapter = {
    platform: "darwin",
    read: async (id) => {
      if (current[id] === ("throw" as never)) throw new Error("no");
      return current[id];
    },
    prompt: async (id) => prompts.includes(id),
    settingsUrl: (id) => (id === "input-monitoring" ? null : `settings:${id}`),
  };
  const p = createPermissions({ adapter, openUrl: async (u) => void opened.push(u), onChange: (s) => void changes.push(s) });
  return { p, current, opened, changes };
}

describe("permissions service", () => {
  it("reports the status with a first-use guide and tells listeners only about changes", async () => {
    const t = service({ microphone: "not-asked" });
    const first = await t.p.status();
    expect(first.states.microphone).toBe("not-asked");
    expect(first.guides.dictation.next).toEqual({ id: "microphone", state: "not-asked", action: "request" });
    await t.p.status();
    expect(t.changes).toHaveLength(1);
    t.current.microphone = "granted";
    await t.p.status();
    expect(t.changes).toHaveLength(2);
    expect(t.changes[1]?.guides.dictation.next).toBeNull();
  });

  it("reads a permission the system cannot answer as unknown", async () => {
    const t = service({ accessibility: "throw" as never });
    expect((await t.p.status()).states.accessibility).toBe("unknown");
  });

  it("shows the prompt for a permission not asked yet and does not open settings", async () => {
    const t = service({ microphone: "not-asked" }, ["microphone"]);
    await t.p.request("microphone");
    expect(t.opened).toEqual([]);
  });

  it("opens the settings pane when the prompt was refused before or does not exist", async () => {
    const t = service({ microphone: "denied", accessibility: "not-asked" }, ["accessibility"]);
    await t.p.request("microphone");
    expect(t.opened).toEqual(["settings:microphone"]);
    t.current.accessibility = "not-asked";
    const noPrompt = service({ accessibility: "not-asked" });
    await noPrompt.p.request("accessibility");
    expect(noPrompt.opened).toEqual(["settings:accessibility"]);
  });

  it("does nothing for a permission that is granted or not needed", async () => {
    const t = service({ microphone: "granted", accessibility: "not-needed" });
    await t.p.request("microphone");
    await t.p.request("accessibility");
    expect(t.opened).toEqual([]);
  });

  it("returns false when there is no pane or opening it fails", async () => {
    const t = service({});
    expect(await t.p.openSettings("input-monitoring")).toBe(false);
    const failing = createPermissions({
      adapter: { platform: "darwin", read: async () => "denied", prompt: async () => false, settingsUrl: () => "x" },
      openUrl: async () => {
        throw new Error("no handler");
      },
    });
    expect(await failing.openSettings("microphone")).toBe(false);
    expect(await t.p.openSettings("microphone")).toBe(true);
  });

  it("works without a change listener", async () => {
    const p = createPermissions({ adapter: noPermissionsAdapter, openUrl: async () => {} });
    expect((await p.status()).platform).toBe("other");
  });
});

describe("first-use guide", () => {
  it("lists dictation's steps in the order the system should be asked and points at the first open one", () => {
    const g = guideFor({ ...all("granted"), microphone: "granted", "input-monitoring": "denied", accessibility: "not-asked" }, "dictation");
    expect(g.steps.map((s) => [s.id, s.action])).toEqual([
      ["microphone", "none"],
      ["input-monitoring", "open-settings"],
      ["accessibility", "request"],
    ]);
    expect(g.next?.id).toBe("input-monitoring");
  });

  it("is finished when everything is granted or not needed here", () => {
    expect(guideFor({ ...all("not-needed"), microphone: "granted" }, "dictation").next).toBeNull();
  });

  it("never treats an unknown or restricted state as granted", () => {
    expect(guideFor(all("unknown"), "dictation").next?.id).toBe("microphone");
    expect(guideFor(all("restricted"), "dictation").next?.action).toBe("open-settings");
  });
});

describe("hotkey permissions", () => {
  it("are ready when Input Monitoring and Accessibility are granted or not needed, whatever the microphone says", () => {
    expect(hotkeyPermissionsReady({ ...all("granted"), microphone: "denied" })).toBe(true);
    expect(hotkeyPermissionsReady({ ...all("not-needed"), microphone: "granted" })).toBe(true);
    expect(hotkeyPermissionsReady({ ...all("granted"), accessibility: "denied" })).toBe(false);
    expect(hotkeyPermissionsReady({ ...all("granted"), "input-monitoring": "unknown" })).toBe(false);
  });
});

describe("every state, on both systems", () => {
  const raw: [string, PermissionState][] = [
    ["granted", "granted"],
    ["not-determined", "not-asked"],
    ["denied", "denied"],
    ["restricted", "restricted"],
    ["weird", "unknown"],
  ];
  it("Mac maps each system answer; Accessibility with no prompt shown yet is not-asked, a refused prompt is denied", async () => {
    for (const [from, to] of raw) {
      const { prefs } = fakePrefs({ mic: from });
      expect(await macAdapter(prefs, async () => ({ status: () => "unknown", request: () => true })).read("microphone")).toBe(to);
    }
    const { prefs } = fakePrefs();
    const a = macAdapter(prefs, async () => ({ status: () => "unknown", request: () => true }));
    expect(await a.read("accessibility")).toBe("not-asked");
    await a.prompt("accessibility");
    expect(await a.read("accessibility")).toBe("denied");
    expect(await a.read("input-monitoring")).toBe("not-asked");
  });

  it("Windows maps the same answers for the microphone and has no Accessibility or Input Monitoring at all", async () => {
    for (const [from, to] of raw) expect(await windowsAdapter({ getMediaAccessStatus: () => from }).read("microphone")).toBe(to);
    const w = windowsAdapter({ getMediaAccessStatus: () => "granted" });
    expect(await w.read("accessibility")).toBe("not-needed");
    expect(await w.read("input-monitoring")).toBe("not-needed");
    expect(await w.prompt("microphone")).toBe(false);
    expect(w.settingsUrl("accessibility")).toBeNull();
  });

  it("a granted microphone with no device or a busy one reports that, never as blocked, and nothing is asked of the person", async () => {
    for (const device of ["no-device", "device-busy"] as const) {
      const opened: string[] = [];
      const p = createPermissions({ adapter: windowsAdapter({ getMediaAccessStatus: () => "granted" }), openUrl: async (u) => void opened.push(u), micDevice: () => device });
      const s = await p.status();
      expect(s.states.microphone).toBe(device);
      expect(s.guides.dictation.next).toBeNull();
      await p.request("microphone");
      expect(opened).toEqual([]);
    }
  });

  it("the device probe never hides a real block", async () => {
    const p = createPermissions({ adapter: windowsAdapter({ getMediaAccessStatus: () => "denied" }), openUrl: async () => {}, micDevice: () => "no-device" });
    expect((await p.status()).states.microphone).toBe("denied");
  });

  it("Mac with both key permissions allowed lets a failed hotkey be retried; Windows always may", () => {
    expect(hotkeyPermissionsReady({ ...all("granted") })).toBe(true);
    expect(hotkeyPermissionsReady({ ...all("not-needed") })).toBe(true);
    expect(hotkeyPermissionsReady({ ...all("denied") })).toBe(false);
    expect(guideFor({ ...all("not-asked") }, "dictation").next?.id).toBe("microphone");
  });
});

function macWith(over: Partial<{ secure: boolean; misplaced: boolean; conflict: boolean; moved: boolean; refuse: boolean }> = {}) {
  const h = { secure: false, misplaced: false, conflict: false, moved: false, refuse: false, ...over };
  const adapter = macAdapter(fakePrefs().prefs, async () => ({ status: () => "granted", request: () => true }), {
    secureInput: async () => h.secure,
    misplaced: () => h.misplaced,
    move(onConflict) {
      if (h.refuse) throw new Error("refused");
      if (h.conflict) onConflict();
      return h.moved;
    },
  });
  return { h, permissions: createPermissions({ adapter, openUrl: async () => {} }) };
}

describe("Mac Secure Input and install place", () => {
  it("reports Secure Input and a misplaced app on a Mac, and clears them by itself", async () => {
    const { h, permissions } = macWith({ secure: true, misplaced: true });
    expect(await permissions.status()).toMatchObject({ secureInput: true, misplaced: true });
    h.secure = false;
    h.misplaced = false;
    expect(await permissions.status()).toMatchObject({ secureInput: false, misplaced: false });
  });

  it("reads a failing Secure Input check as not secure", async () => {
    const adapter = macAdapter(fakePrefs().prefs, async () => ({ status: () => "granted", request: () => true }), {
      secureInput: async () => {
        throw new Error("no symbol");
      },
      misplaced: () => false,
      move: () => false,
    });
    expect((await createPermissions({ adapter, openUrl: async () => {} }).status()).secureInput).toBe(false);
  });

  it("moves only a misplaced app, and says what happened", async () => {
    const ok = macWith({ misplaced: true, moved: true });
    expect(ok.permissions.moveToApplications()).toBe("moved");
    expect(macWith({ misplaced: true, conflict: true }).permissions.moveToApplications()).toBe("exists");
    expect(macWith({ misplaced: true }).permissions.moveToApplications()).toBe("failed");
    expect(macWith({ misplaced: true, refuse: true }).permissions.moveToApplications()).toBe("failed");
    expect(macWith({ misplaced: false, moved: true }).permissions.moveToApplications()).toBe("not-needed");
  });

  it("never appears on Windows or elsewhere", async () => {
    for (const adapter of [windowsAdapter(fakePrefs().prefs), noPermissionsAdapter]) {
      const permissions = createPermissions({ adapter, openUrl: async () => {} });
      const s = await permissions.status();
      expect("secureInput" in s || "misplaced" in s).toBe(false);
      expect(permissions.moveToApplications()).toBe("not-needed");
    }
  });
});

describe("polling while a window is visible", () => {
  it("ticks only while visible and stops when told", () => {
    let visible = false;
    let fire = () => {};
    let cleared = false;
    const stop = pollWhileVisible(
      () => visible,
      () => void ticks++,
      {
        everyMs: 3000,
        timers: {
          setInterval: ((fn: () => void, ms: number) => ((fire = fn), expect(ms).toBe(3000), 1)) as unknown as typeof setInterval,
          clearInterval: (() => void (cleared = true)) as unknown as typeof clearInterval,
        },
      },
    );
    let ticks = 0;
    fire();
    expect(ticks).toBe(0);
    visible = true;
    fire();
    expect(ticks).toBe(1);
    stop();
    expect(cleared).toBe(true);
  });
});
