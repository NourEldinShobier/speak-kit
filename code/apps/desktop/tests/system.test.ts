import { afterEach, describe, expect, it } from "vite-plus/test";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launch, onMain, removeDir, unloadEngine, type Launched } from "./harness";

const running: Launched[] = [];
const tmpDirs: string[] = [];
const start = async (o: Parameters<typeof launch>[0] = {}) => {
  const l = await launch({ ...o, env: { SPEAKKIT_TEST: "1", ...o.env } });
  running.push(l);
  return l;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
  await Promise.all(tmpDirs.splice(0).map(removeDir));
});

const outDir = () => {
  const d = mkdtempSync(path.join(tmpdir(), "speakkit-out-"));
  tmpDirs.push(d);
  return d;
};
const DONE = { setupDone: true, setupSkipped: false };
const configOf = (l: Launched) => JSON.parse(readFileSync(path.join(l.userData, "config.json"), "utf8"));
const hook = <T>(l: Launched, fn: string, ...a: unknown[]) => l.app.evaluate((_, [f, args]) => (globalThis as any).__speakkit[f as string](...(args as unknown[])) as T, [fn, a] as const);
const hide = (l: Launched) => onMain(l, (w) => w.hide());
const settings = async (l: Launched, page: string) => {
  const link = page === "About" ? "General" : page;
  await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: link }).click();
  await l.page.getByRole("heading", { name: link, level: 1 }).waitFor();
  // the former About content sits in the General page's Advanced fold
  if (page === "About") await l.page.getByRole("button", { name: /^Advanced/ }).click();
};
const until = async (f: () => Promise<boolean> | boolean, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(await f()).toBe(true);
};

describe("global shortcuts (the OS is simulated; a real key press cannot be sent from here)", () => {
  it("the two defaults are registered", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect(await hook<string[]>(l, "registeredShortcuts")).toEqual(["Ctrl+Alt+S", "Ctrl+Alt+Space"]);
  });

  it("the recorder rebinds a key, rejects a bad combination, and Escape cancels", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await settings(l, "Shortcuts");
    const row = l.page.locator('[data-shortcut="play-pause"]');
    await row.getByRole("button", { name: "Change Play or pause shortcut" }).click();
    await l.page.getByTestId("recording").waitFor();
    await l.page.keyboard.press("Escape");
    await l.page.getByTestId("recording").waitFor({ state: "detached" });

    await row.getByRole("button", { name: "Change Play or pause shortcut" }).click();
    await l.page.keyboard.press("KeyA"); // no modifier
    await l.page.getByTestId("shortcut-problem").getByText("Use Ctrl or Alt together with another key.").waitFor();
    await l.page.keyboard.press("Control+Alt+KeyQ");
    await row.getByText("Q", { exact: true }).waitFor();
    await expect.poll(() => configOf(l).shortcuts["play-pause"]).toBe("Ctrl+Alt+Q");
    expect(await hook<string[]>(l, "registeredShortcuts")).toContain("Ctrl+Alt+Q");
    expect(await hook<string[]>(l, "registeredShortcuts")).not.toContain("Ctrl+Alt+Space");

    await l.page.getByRole("button", { name: "Reset all" }).click();
    await l.page.getByRole("dialog").getByRole("button", { name: "Reset all" }).click();
    await expect.poll(() => configOf(l).shortcuts["play-pause"]).toBe("Ctrl+Alt+Space");
  });

  it("a combination another app owns is reported with one alternative and never taken silently", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await hook(l, "foreignShortcuts", ["Ctrl+Alt+Q"]);
    await settings(l, "Shortcuts");
    const row = l.page.locator('[data-shortcut="play-pause"]');
    await row.getByRole("button", { name: "Change Play or pause shortcut" }).click();
    await l.page.keyboard.press("Control+Alt+KeyQ");
    const problem = row.getByTestId("shortcut-problem");
    await problem.getByText("Another app is using it.").waitFor();
    await problem.getByRole("button", { name: "Use Ctrl+Alt+Shift+Q" }).click();
    await expect.poll(() => configOf(l).shortcuts["play-pause"]).toBe("Ctrl+Alt+Shift+Q");
  });

  it("a conflict at start-up shows on its row", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await hook(l, "foreignShortcuts", ["Ctrl+Alt+S"]);
    await settings(l, "Shortcuts");
    await l.page.locator('[data-shortcut="read-selection"]').getByText("Another app is using Ctrl+Alt+S.").waitFor();
  });
});

describe("reading without a player card, and the tray", () => {
  const TEXT = "One short sentence here. Another short sentence here. A third short sentence here.";
  /** Every window of the app: none of them is the old mini player, and the audio page is never visible. */
  const windows = (l: Launched) => l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ url: w.webContents.getURL(), visible: w.isVisible() })));

  it("plays on a hidden audio page, pauses, resumes and steps through the tray and commands; finished goes away on its own", async () => {
    const l = await start({ config: DONE, env: { SPEAKKIT_FAKE_LATENCY_MS: "150" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await hook(l, "readText", TEXT);
    await until(async () => (await hook<string>(l, "readerStatus")) === "playing");
    const open = await windows(l);
    expect(open.some((w) => w.url.includes("audio.html"))).toBe(true);
    expect(open.some((w) => w.url.includes("mini.html"))).toBe(false);
    expect(open.filter((w) => w.url.includes("audio.html")).every((w) => !w.visible)).toBe(true);
    expect(await hook<string>(l, "trayState")).toMatch(/^working\|Speak Kit - Reading \d of 3: One short sentence here\./);
    const labels = async () => (await hook<{ label: string }[]>(l, "trayItems")).map((i) => i.label);
    expect(await labels()).toEqual(expect.arrayContaining(["Pause", "Stop"]));

    await hook(l, "clickTray", "Pause");
    await until(async () => (await hook<string>(l, "readerStatus")) === "paused");
    expect(await hook<string>(l, "trayState")).toMatch(/^paused\|Speak Kit - Paused:/);
    expect(await labels()).toContain("Resume");
    await hook(l, "clickTray", "Resume");
    await until(async () => (await hook<string>(l, "readerStatus")) === "playing");
    await hook(l, "readerCommand", { type: "step", by: 1 });
    await until(async () => (await hook<string>(l, "readerStatus")) === "playing");

    await until(async () => (await hook<string>(l, "readerStatus")) === "finished", 30_000);
    await until(async () => (await windows(l)).every((w) => !w.url.includes("audio.html")), 15_000); // the audio page leaves after a few seconds
    expect(await hook<string>(l, "trayState")).toMatch(/^normal\|/);
  }, 90_000);

  it("stop ends a reading and destroys the audio page", async () => {
    const l = await start({ config: DONE, env: { SPEAKKIT_FAKE_LATENCY_MS: "150" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await hook(l, "readText", TEXT);
    await until(async () => (await hook<string>(l, "readerStatus")) === "playing");
    await hook(l, "clickTray", "Stop");
    await until(async () => (await hook<string>(l, "readerStatus")) === "idle");
    await until(async () => (await windows(l)).every((w) => !w.url.includes("audio.html")));
  }, 60_000);

  it("the tray menu stays short when the engine sleeps: the icon follows it, no engine row (owner decision D28), and reading wakes it", async () => {
    const l = await start({ config: DONE, env: { SPEAKKIT_FAKE_LATENCY_MS: "150" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await unloadEngine(l);
    // The tray follows the engine a moment later, once the app has read the server's health again.
    await expect.poll(() => hook<string>(l, "trayState")).toMatch(/^asleep\|/);
    const labels = (await hook<{ label: string }[]>(l, "trayItems")).map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(["Open Speak Kit", "General", "Quit Speak Kit"]));
    expect(labels.filter((n) => /engine/i.test(n))).toEqual([]);
    // The engine wakes by itself when something is read.
    await hook(l, "readText", TEXT);
    await until(async () => (await hook<string>(l, "readerStatus")) === "playing");
  });
});

describe("export audio", () => {
  /** Opens the export dialog the way the app shell is told to by the main process, then types the text to export. */
  const writeNote = async (l: Launched) => {
    await onMain(l, (w) => w.webContents.send("speakkit:ui", { type: "export", text: "" }));
    await l.page.getByRole("dialog", { name: "Export audio" }).waitFor();
    await l.page.getByRole("textbox", { name: "Text to export" }).fill("Exporting is simple. Each sentence is rendered once. Then the file is saved.");
  };

  it("WAV: renders with progress, saves the file, shows where, and a toast follows when the window is hidden", async () => {
    const dir = outDir();
    const l = await start({ config: { ...DONE, exportPrefs: { format: "wav", mp3Kbps: 192, folder: dir } }, env: { SPEAKKIT_FAKE_LATENCY_MS: "250" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await writeNote(l);
    await l.page.getByRole("textbox", { name: "File name" }).fill("My note");
    expect(await l.page.getByTestId("export-estimate").textContent()).toMatch(/About \d+ KB/);
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-progress").waitFor();
    await l.page.getByRole("button", { name: "Run in background" }).click();
    await l.page.getByTestId("export-pill").waitFor();
    await hide(l);
    await until(() => existsSync(path.join(dir, "My note.wav")), 20_000);
    const bytes = readFileSync(path.join(dir, "My note.wav"));
    expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString()).toBe("WAVE");
    expect(readdirSync(dir)).toEqual(["My note.wav"]); // no .part file left
    await until(async () => (await hook<{ title: string }[]>(l, "toasts")).some((t) => t.title === "Export finished"), 10_000);
  }, 60_000);

  it("MP3: encoded in the worker thread, with an MPEG frame header", async () => {
    const dir = outDir();
    const l = await start({ config: { ...DONE, exportPrefs: { format: "mp3", mp3Kbps: 128, folder: dir } } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await writeNote(l);
    await l.page.getByRole("textbox", { name: "File name" }).fill("Spoken");
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-done").waitFor();
    const mp3 = readFileSync(path.join(dir, "Spoken.mp3"));
    expect([mp3[0], mp3[1]! & 0xe0]).toEqual([0xff, 0xe0]);
    expect(mp3.length).toBeGreaterThan(1000);
    await l.page.getByRole("button", { name: "Show in folder" }).waitFor();
  }, 60_000);

  it("an existing file asks: Keep both writes beside it; Replace overwrites", async () => {
    const dir = outDir();
    const l = await start({ config: { ...DONE, exportPrefs: { format: "wav", mp3Kbps: 192, folder: dir } } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await writeNote(l);
    await l.page.getByRole("textbox", { name: "File name" }).fill("Same");
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-done").waitFor();
    await l.page.getByRole("button", { name: "Close" }).first().click();

    await writeNote(l);
    await l.page.getByRole("textbox", { name: "File name" }).fill("Same");
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-exists").waitFor();
    await l.page.getByRole("button", { name: "Keep both" }).click();
    await l.page.getByTestId("export-done").waitFor();
    expect(readdirSync(dir).sort()).toEqual(["Same (2).wav", "Same.wav"]);
    await l.page.getByRole("button", { name: "Close" }).first().click();

    await writeNote(l);
    await l.page.getByRole("textbox", { name: "File name" }).fill("Same");
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByRole("button", { name: "Replace" }).click();
    await l.page.getByTestId("export-done").waitFor();
    expect(readdirSync(dir).sort()).toEqual(["Same (2).wav", "Same.wav"]);
  }, 90_000);

  it("Cancel export stops the job and leaves no file", async () => {
    const dir = outDir();
    const l = await start({ config: { ...DONE, exportPrefs: { format: "wav", mp3Kbps: 192, folder: dir } }, env: { SPEAKKIT_FAKE_LATENCY_MS: "700" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await writeNote(l);
    await l.page.getByRole("textbox", { name: "Text to export" }).fill("A long reading. With several sentences. Rendered slowly. For the cancel test.");
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-progress").waitFor();
    await l.page.getByRole("button", { name: "Cancel export" }).click();
    await l.page.getByText("The export was cancelled. No file was written.").waitFor();
    expect(readdirSync(dir)).toEqual([]);
  }, 60_000);

  it("Quit lists the exports that would stop", async () => {
    const dir = outDir();
    const l = await start({ config: { ...DONE, exportPrefs: { format: "wav", mp3Kbps: 192, folder: dir } }, env: { SPEAKKIT_FAKE_LATENCY_MS: "700" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await writeNote(l);
    await l.page.getByRole("button", { name: "Export", exact: true }).click();
    await l.page.getByTestId("export-progress").waitFor();
    await l.page.getByRole("button", { name: "Run in background" }).click();
    await hook(l, "clickTray", "Quit Speak Kit");
    const list = l.page.getByRole("dialog", { name: "Quit Speak Kit?" });
    await list.getByText("An export is running.").waitFor();
    await list.getByText("Cancelled, no file is kept").waitFor();
  }, 60_000);
});

describe("updates (electron-updater is replaced by a fake that reports a new version)", () => {
  it("Check, download, Install when I quit, Restart now: never forced, one pill, one card", async () => {
    const l = await start({ config: DONE, env: { SPEAKKIT_FAKE_UPDATE: "0.2.0" } });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect(await l.page.getByTestId("update-pill").count()).toBe(0);
    await settings(l, "About");
    await l.page.getByRole("button", { name: "Check now" }).click();
    await l.page.getByTestId("update-ready").waitFor();
    await l.page.getByTestId("update-ready").getByText("Speak Kit 0.2.0 is ready").waitFor();
    expect(await hook<number>(l, "installs")).toBe(0);

    // General shows the card itself, so the title bar pill appears on the other pages only: one announcement per screen.
    expect(await l.page.getByTestId("update-pill").count()).toBe(0);
    await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Library" }).click();
    await l.page.getByTestId("update-pill").click();
    await l.page.getByRole("dialog").getByRole("button", { name: "Install when I quit" }).click();
    await l.page.getByText("It installs when you quit Speak Kit.").first().waitFor();
    expect(await hook<number>(l, "installs")).toBe(0);

    await l.page.getByRole("button", { name: "Restart now" }).first().click();
    await l.page.getByTestId("updating-card").waitFor();
    await l.page.getByText("Speak Kit will reopen where you left off.").waitFor();
    await until(async () => (await hook<number>(l, "installs")) === 1);
  }, 60_000);

  it("a source checkout reports that it does not update itself", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await settings(l, "About");
    await l.page
      .getByText(/does not update itself/)
      .first()
      .waitFor();
  });
});

describe("the extension", () => {
  it("Show path reveals the extension folder (nothing opens under test) and the three steps name it", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Browser", exact: true }).click();
    const guide = l.page.getByTestId("install-guide");
    await guide.getByText("Load unpacked").first().waitFor();
    expect(await guide.locator("code").textContent()).toBe(path.join(l.userData, "extension")); // the stable copy, not the build folder
    await l.page.getByRole("button", { name: "Show path" }).click();
    // A missing folder would show the error banner; a drag and drop is gone (owner decision).
    await l.page.getByTestId("install-extension").waitFor();
    expect(await l.page.getByText(/folder is missing or incomplete/).count()).toBe(0);
  });
});

type Status = { platform: string; states: Record<string, string>; guides: { dictation: { steps: { id: string }[] } } };
const bridge = <T = unknown>(l: Launched, fn: string, ...a: unknown[]) =>
  l.page.evaluate(([f, args]) => (window as unknown as Record<string, Record<string, (...x: unknown[]) => unknown>>)["speakkitPermissions"]![f as string]!(...(args as unknown[])), [
    fn,
    a,
  ] as const) as Promise<T>;

describe("permissions bridge", () => {
  it("answers through the preload bridge: Windows has a microphone switch and no other permission, and a bad id is refused", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    const status = await bridge<Status>(l, "status");
    expect(status.platform).toBe(process.platform === "darwin" ? "darwin" : "win32");
    if (process.platform === "win32") {
      expect(status.states).toMatchObject({ accessibility: "not-needed", "input-monitoring": "not-needed" });
      expect(status.states.microphone).toMatch(/^(granted|not-asked|denied|restricted|no-device|device-busy|unknown)$/); // no-device: a machine without a microphone
      expect(await bridge(l, "openSettings", "accessibility")).toBe(false);
    }
    expect(status.guides.dictation.steps.map((x: { id: string }) => x.id)).toEqual(["microphone", "input-monitoring", "accessibility"]);
    await expect(bridge(l, "request", "camera")).rejects.toThrow(/ipc-invalid-args/);
  }, 60_000);
});

describe("shutdown", () => {
  it("Speak Kit.exe --quit asks the running instance to exit and the port closes", async () => {
    const first = await start({ config: DONE });
    await first.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    const proc = first.app.process();
    const exited = new Promise<void>((r) => (proc.exitCode !== null ? r() : proc.once("exit", () => r())));
    await launch({ userData: first.userData, port: first.port, args: ["--quit"] }).catch(() => null);
    await exited;
    await expect(fetch(`http://127.0.0.1:${first.port}/v1/health`)).rejects.toThrow();
  }, 60_000);
});
