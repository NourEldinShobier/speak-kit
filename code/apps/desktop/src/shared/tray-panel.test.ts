import { describe, expect, it } from "vite-plus/test";
import type { ExportView } from "./export";
import type { TrayContext } from "./tray";
import { trayPanelView } from "./tray-panel";
import { placePanel } from "../main/tray-panel-place";

const ctx = (dictation?: TrayContext["dictation"]): TrayContext =>
  ({
    health: null,
    serverError: null,
    reader: { status: "idle" },
    update: { kind: "idle", checkedAtMs: null },
    exportsRunning: 0,
    shortcuts: {},
    platform: "win32",
    ...(dictation && { dictation }),
  }) as unknown as TrayContext;
const job = (over: Partial<ExportView>): ExportView => ({ id: "1", name: "Why local-first matters.mp3", stage: "rendering", progress: 0.58, done: 1, total: 3, ...over });

describe("trayPanelView", () => {
  it("is idle with the dictation key when dictation is on", () => {
    expect(trayPanelView(ctx({ enabled: true, hotkey: "RightCtrl" }), [])).toMatchObject({ mode: "idle", key: expect.any(String) });
    expect(trayPanelView(ctx(), [])).toEqual({ mode: "idle" });
  });
  it("shows the running export with its file, sentence and percent", () => {
    expect(trayPanelView(ctx(), [job({})])).toEqual({ mode: "exporting", name: "Why local-first matters.mp3", percent: 58, sentence: { n: 2, total: 3 } });
  });
  it("leaves out the sentence once rendering is over, and ignores finished exports", () => {
    expect(trayPanelView(ctx(), [job({ stage: "encoding" })])).not.toHaveProperty("sentence");
    expect(trayPanelView(ctx(), [job({ stage: "done" as ExportView["stage"] })])).toEqual({ mode: "idle" });
  });
  it("puts dictation before an export", () => {
    expect(trayPanelView(ctx({ enabled: true, hotkey: "RightCtrl", recording: true }), [job({})]).mode).toBe("dictating");
  });
  it("names the target program while recording", () => {
    expect(trayPanelView(ctx({ enabled: true, hotkey: "RightCtrl", recording: true, target: "Notepad" }), [])).toMatchObject({ mode: "dictating", app: "Notepad" });
  });
});

describe("placePanel", () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const size = { width: 372, height: 228 };
  it("opens above an icon in a bottom taskbar, centred on it", () => {
    expect(placePanel({ x: 1500, y: 1040, width: 24, height: 40 }, size, area)).toMatchObject({ x: 1326, y: 812 });
  });
  it("opens below an icon in a top bar", () => {
    expect(placePanel({ x: 600, y: 0, width: 24, height: 30 }, size, { ...area, y: 30, height: 1010 })).toMatchObject({ y: 30 });
  });
  it("stays inside the work area at the right edge", () => {
    expect(placePanel({ x: 1900, y: 1040, width: 20, height: 40 }, size, area).x).toBe(1920 - 372);
  });
});
