import { describe, expect, it } from "vite-plus/test";
import type { EngineState, Health } from "@speakkit/protocol";
import { IDLE_READER, type ReaderState } from "./reader";
import { DEFAULT_SHORTCUTS } from "./shortcuts";
import { trayIconState, trayIconVariant, trayMenuModel, trayTooltipFor, type TrayContext } from "./tray";

const health = (state: EngineState): Health => ({ app: "speakkit", version: "1", apiVersion: 1, engine: { id: "kokoro", state } });
const reader = (status: ReaderState["status"]): ReaderState => ({ ...IDLE_READER, status, title: "Chapter one", index: 2, total: 9, source: "selection" });
const ctx = (over: Partial<TrayContext> = {}): TrayContext => ({
  health: health("ready"),
  serverError: null,
  reader: IDLE_READER,
  update: { kind: "idle", checkedAtMs: null },
  exportsRunning: 0,
  shortcuts: DEFAULT_SHORTCUTS,
  ...over,
});
const labels = (c: TrayContext) => trayMenuModel(c).flatMap((i) => (i.type === "item" ? [i.label] : []));

describe("tray icon state", () => {
  it("maps engine, reading, export and update to one icon", () => {
    const cases: [Partial<TrayContext>, string][] = [
      [{}, "normal"],
      [{ health: health("unloaded") }, "asleep"],
      [{ health: health("loading") }, "working"],
      [{ health: health("error") }, "error"],
      [{ serverError: { code: "unexpected", args: { detail: "EADDRINUSE" } } }, "error"],
      [{ reader: reader("playing") }, "working"],
      [{ reader: reader("preparing") }, "working"],
      [{ reader: reader("paused") }, "paused"],
      [{ exportsRunning: 1 }, "working"],
      [{ update: { kind: "ready", version: "0.2.0", onQuit: false } }, "attention"],
      [{ update: { kind: "ready", version: "0.2.0", onQuit: false }, health: health("error") }, "error"],
      [{ update: { kind: "ready", version: "0.2.0", onQuit: false }, reader: reader("paused") }, "paused"],
    ];
    for (const [over, want] of cases) expect(trayIconState(ctx(over)), JSON.stringify(over)).toBe(want);
    // The recording mark wins over every one of them.
    for (const [over] of cases) expect(trayIconState(ctx({ ...over, meeting: true })), JSON.stringify(over)).toBe("recording");
  });
});

describe("tray tooltip", () => {
  it("names what is happening, most specific first", () => {
    expect(trayTooltipFor(ctx({ meeting: true, meetingSeconds: 751, exportsRunning: 2 }))).toBe("Speak Kit: recording a meeting, 12:31");
    expect(trayTooltipFor(ctx({ reader: reader("playing") }))).toBe("Speak Kit - Reading 3 of 9: Chapter one");
    expect(trayTooltipFor(ctx({ reader: reader("paused") }))).toBe("Speak Kit - Paused: Chapter one");
    expect(trayTooltipFor(ctx({ exportsRunning: 2 }))).toBe("Speak Kit - Exporting 2 files");
    expect(trayTooltipFor(ctx({ update: { kind: "ready", version: "0.2.0", onQuit: false } }))).toBe("Speak Kit - Update 0.2.0 ready");
    expect(trayTooltipFor(ctx({ health: health("unloaded") }))).toBe("Speak Kit - Unloaded (wakes on play)");
  });
});

describe("tray menu, dictation", () => {
  const dictation = (enabled: boolean) => ctx({ dictation: { enabled, hotkey: "ControlLeft+AltLeft+Space" } });

  it("has no dictation rows where dictation cannot run", () => {
    expect(labels(ctx()).filter((l) => /dictat/i.test(l))).toEqual([]);
  });

  it("puts the switch, a hint with the hotkey, the history and the settings under Open Speak Kit", () => {
    expect(labels(dictation(true)).slice(0, 6)).toEqual([
      "Open Speak Kit",
      "Dictation",
      "Hold Ctrl Alt Space to dictate",
      "Paste last dictation",
      "Dictation history",
      "Dictation settings",
    ]);
  });

  it("shows the paused state on the icon and in the tooltip", () => {
    const paused = { ...dictation(true), dictation: { enabled: true, hotkey: "ControlRight", paused: true } } as TrayContext;
    expect(labels(paused)).not.toContain("Pause all shortcuts");
    expect(trayIconState(paused)).toBe("paused");
    expect(trayTooltipFor(paused)).toBe("Speak Kit - Shortcuts paused");
    expect(trayTooltipFor(dictation(true))).not.toContain("paused");
  });

  it("names the hotkey with Mac key names on macOS", () => {
    const mac = ctx({ platform: "darwin", dictation: { enabled: true, hotkey: "MetaLeft+AltLeft+Space" } });
    expect(labels(mac)).toContain("Hold Option Command Space to dictate");
  });

  it("shows the switch state, and leaves the hint out while dictation is off", () => {
    const row = (c: TrayContext) => trayMenuModel(c).find((i) => i.type === "item" && i.action === "dictation");
    expect(row(dictation(true))).toMatchObject({ checked: true, enabled: true });
    expect(row(dictation(false))).toMatchObject({ checked: false });
    expect(labels(dictation(false))).not.toContain("Hold Ctrl Alt Space to dictate");
  });

  it("the hint is not clickable", () => {
    const hint = trayMenuModel(dictation(true)).find((i) => i.type === "item" && i.label.startsWith("Hold "));
    expect(hint).toMatchObject({ enabled: false });
  });
});

describe("tray menu", () => {
  it("idle: short menu", () => {
    expect(labels(ctx())).toEqual(["Open Speak Kit", "General", "Check for updates", "Quit Speak Kit"]);
  });
  it("reading and paused swap in Pause or Resume and Stop", () => {
    expect(labels(ctx({ reader: reader("playing") }))).toContain("Pause");
    expect(labels(ctx({ reader: reader("paused") }))).toEqual(expect.arrayContaining(["Resume", "Stop"]));
    expect(labels(ctx({ reader: reader("paused") }))).not.toContain("Pause");
  });
  it("the update row changes; engine rows are gone from the short menu (D28)", () => {
    expect(labels(ctx({ health: health("unloaded") }))).not.toContain("Load the voice engine now");
    expect(labels(ctx({ health: health("error") }))).not.toContain("Restart the voice engine");
    const ready = labels(ctx({ update: { kind: "ready", version: "0.2.0", onQuit: false } }));
    expect(ready).toContain("Restart to update");
    expect(ready).not.toContain("Check for updates");
  });
  it("the update check is disabled while checking or unsupported", () => {
    const check = (u: TrayContext["update"]) => trayMenuModel(ctx({ update: u })).find((i) => i.type === "item" && i.action === "check-updates");
    expect(check({ kind: "checking" })).toMatchObject({ enabled: false, label: "Checking for updates..." });
    expect(check({ kind: "unsupported" })).toMatchObject({ enabled: false });
  });
});

describe("tray menu, recent dictations", () => {
  const withRecent = (recent: string[]) => ctx({ dictation: { enabled: true, hotkey: "ControlRight", recent } });
  const sub = (c: TrayContext) => trayMenuModel(c).find((i) => i.type === "submenu");

  it("has no submenu until something was dictated", () => {
    expect(sub(withRecent([]))).toBeUndefined();
  });

  it("lists the last five, newest first, each copying its own entry", () => {
    const row = sub(withRecent(["a", "b", "c", "d", "e", "f"]));
    expect(row).toMatchObject({ label: "Copy recent dictation" });
    const items = (row as { items: { action: string; label: string }[] }).items;
    expect(items.map((i) => [i.action, i.label])).toEqual([
      ["dictation-copy-0", "a"],
      ["dictation-copy-1", "b"],
      ["dictation-copy-2", "c"],
      ["dictation-copy-3", "d"],
      ["dictation-copy-4", "e"],
    ]);
  });

  it("folds line breaks and cuts a long text with an ellipsis", () => {
    const items = (sub(withRecent(["one\n\n two", "x".repeat(60)])) as { items: { label: string }[] }).items;
    expect(items[0]!.label).toBe("one two");
    expect(items[1]!.label).toBe(`${"x".repeat(47)}…`);
  });
});

describe("Short tray menu (D28)", () => {
  const dictation = { enabled: true, hotkey: "ControlRight" };

  it("shows Cancel export only while exporting, and Dictating in the tooltip while recording", () => {
    expect(labels(ctx({ exportsRunning: 1 }))).toContain("Cancel export");
    expect(labels(ctx())).not.toContain("Cancel export");
    expect(trayTooltipFor(ctx({ dictation: { ...dictation, recording: true } }))).toBe("Speak Kit - Dictating");
  });
});

describe("tray notice", () => {
  it("is the first row, above Open Speak Kit, and opens the app", () => {
    const rows = trayMenuModel(ctx({ notice: "The voice engine failed to start" }));
    expect(rows.slice(0, 3)).toEqual([
      { type: "item", action: "open", label: "The voice engine failed to start", enabled: true },
      { type: "separator" },
      { type: "item", action: "open", label: "Open Speak Kit", enabled: true },
    ]);
  });

  it("leaves the menu as it was without a notice", () => {
    expect(trayMenuModel(ctx())[0]).toEqual({ type: "item", action: "open", label: "Open Speak Kit", enabled: true });
  });
});

describe("tray icon variant", () => {
  it("is dark only on Windows with a dark taskbar", () => {
    expect(trayIconVariant(ctx({ platform: "win32", darkTaskbar: true }))).toBe("dark");
    expect(trayIconVariant(ctx({ platform: "win32", darkTaskbar: false }))).toBe("light");
    expect(trayIconVariant(ctx({ platform: "win32" }))).toBe("light");
    expect(trayIconVariant(ctx({ platform: "darwin", darkTaskbar: true }))).toBe("light");
  });
});
