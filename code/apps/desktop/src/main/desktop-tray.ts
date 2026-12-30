import { app, nativeTheme } from "electron";
import path from "node:path";
import { friendlyAppName } from "./dictation";
import { applyLanguage } from "../shared/i18n";
import { ignore } from "../shared/ignore";
import type { TrayAction, TrayContext } from "../shared/tray";
import type { MeetingState } from "../shared/meetings/contract";
import type { Ctx } from "./context";
import type { createExports } from "./export/service";
import type { createReading } from "./reader/service";
import { createTray } from "./tray";
import { createTrayPanel } from "./tray-panel";
import { trayPanelView, type TrayPanelAction } from "../shared/tray-panel";
import type { createUpdates } from "./updates-service";
import type { DictationService } from "./dictation";

interface TrayParts {
  reading: ReturnType<typeof createReading>;
  exports: ReturnType<typeof createExports>;
  updates: ReturnType<typeof createUpdates>;
  dictation: DictationService;
  meetings: { active(): boolean; state(): MeetingState; stop(): Promise<unknown> };
  /** The notice to show in the menu, if any. */
  notice(): string | undefined;
  requestQuit(): void;
  retryEngine(): Promise<unknown>;
}

type TrayStateParts = Pick<TrayParts, "exports" | "dictation" | "meetings" | "notice">;

/** The program being dictated into: read once when a recording is first seen, never our own window (the panel may be open). */
function createTargetReader(dictation: DictationService) {
  let target: string | undefined;
  return (recording: boolean): string | undefined => {
    if (!recording) return (target = undefined);
    if (target) return target;
    const exe = dictation.os?.foreground()?.exe;
    if (exe && exe.toLowerCase() !== path.basename(process.execPath).toLowerCase()) target = friendlyAppName(exe);
    return target;
  };
}

/** What the menu is built from: the shared state plus the live counts of the features. */
function trayContext(ctx: Ctx, { exports, dictation, meetings, notice }: TrayStateParts, targetOf: (recording: boolean) => string | undefined): TrayContext {
  const note = notice();
  const m = meetings.state();
  const recording = dictation.speech.view().recording;
  const target = targetOf(recording);
  return {
    ...(note && { notice: note }),
    health: ctx.state.health,
    serverError: ctx.state.serverError,
    reader: ctx.state.reader,
    update: ctx.state.update,
    exportsRunning: exports.runningCount(),
    meeting: meetings.active(),
    ...(m.state === "recording" && { meetingSeconds: Math.floor(m.elapsedMs / 1000) }),
    shortcuts: ctx.config.shortcuts,
    platform: process.platform,
    darkTaskbar: nativeTheme.shouldUseDarkColorsForSystemIntegratedUI,
    ...(dictation.status().supported && {
      dictation: {
        enabled: ctx.config.dictation.enabled,
        hotkey: ctx.config.dictation.hotkey,
        paused: dictation.controls.paused,
        recent: dictation.history.recent(),
        recording,
        ...(target && { target }),
      },
    }),
  };
}

/** What the menu's items do. */
function trayActions(ctx: Ctx, { reading, exports, updates, dictation, meetings, requestQuit, retryEngine }: Omit<TrayParts, "notice">): Record<TrayAction, () => void> {
  const openDictation = (page: "dictation" | "history") => () => (ctx.showWindow(), ctx.sendUi({ type: "nav", page }));
  const actions: Record<TrayAction, () => void> = {
    dictation: dictation.toggle,
    "paste-last": () => void dictation.controls.pasteLast(),
    "pause-shortcuts": () => dictation.controls.setPaused(!dictation.controls.paused),
    "dictation-history": openDictation("history"),
    "dictation-settings": openDictation("dictation"),
    "dictation-copy-0": () => dictation.history.copyRecent(0),
    "dictation-copy-1": () => dictation.history.copyRecent(1),
    "dictation-copy-2": () => dictation.history.copyRecent(2),
    "dictation-copy-3": () => dictation.history.copyRecent(3),
    "dictation-copy-4": () => dictation.history.copyRecent(4),
    open: ctx.showWindow,
    pause: () => reading.controller.command({ type: "pause" }),
    resume: () => reading.controller.command({ type: "resume" }),
    stop: () => reading.controller.command({ type: "stop" }),
    "cancel-export": () => void exports.cancelAll(),
    wake: () => void ctx.server.warm().catch(ignore), // a failed warm-up shows as the engine state
    "restart-engine": () => void retryEngine(),
    settings: () => {
      ctx.showWindow();
      ctx.sendUi({ type: "nav", page: "settings", sub: "general" });
    },
    "check-updates": () => void updates.updates.checkAndDownload(),
    "restart-update": () => void updates.updates.installNow(),
    quit: requestQuit,
    "stop-meeting": () => void meetings.stop(),
  };
  return actions;
}

/** What the panel's buttons do; mostly the menu's own actions. */
function trayPanelActions(ctx: Ctx, { dictation, meetings, actions }: Pick<TrayParts, "dictation" | "meetings"> & { actions: Record<TrayAction, () => void> }): Record<TrayPanelAction, () => void> {
  const openRunning = () => {
    const m = meetings.state();
    if (m.state !== "recording") return false;
    ctx.showWindow();
    ctx.sendUi({ type: "open-meeting", id: m.meetingId, recording: true });
    return true;
  };
  const panelActions: Record<TrayPanelAction, () => void> = {
    dictation: actions.dictation,
    "restart-dictation": () => void dictation.retryHotkey(true),
    // While one is being recorded, both lead to its page.
    "record-meeting": () => {
      if (openRunning()) return;
      ctx.showWindow();
      ctx.sendUi({ type: "record-meeting" });
    },
    "open-meeting": () => void openRunning(),
    "stop-meeting": actions["stop-meeting"],
    "copy-last": actions["dictation-copy-0"],
    pause: actions.pause,
    resume: actions.resume,
    stop: actions.stop,
    quit: actions.quit,
    open: actions.open,
    settings: actions.settings,
    "cancel-export": actions["cancel-export"],
    "cancel-dictation": () => dictation.actions.hudAction("cancel-recording"),
  };
  return panelActions;
}

/** The tray icon and its menu: what the menu shows comes from the shared state, what its items do from the features. */
export function setupTray(ctx: Ctx, { reading, exports, updates, dictation, meetings, notice, requestQuit, retryEngine }: TrayParts) {
  const targetOf = createTargetReader(dictation);
  const context = () => trayContext(ctx, { exports, dictation, meetings, notice }, targetOf);
  const actions = trayActions(ctx, { reading, exports, updates, dictation, meetings, requestQuit, retryEngine });
  const live = () => {
    const m = meetings.state();
    const last = dictation.history.latest();
    return {
      hotkeyFailed: !!dictation.status().hotkeyFailed,
      ...(m.state === "recording" && { meeting: { id: m.meetingId, title: m.title, seconds: Math.floor(m.elapsedMs / 1000) } }),
      ...(last && { last }),
    };
  };
  const panelActions = trayPanelActions(ctx, { dictation, meetings, actions });
  const panel = createTrayPanel({ view: () => trayPanelView(context(), ctx.state.exports, live()), language: () => ctx.config.language, act: (a) => panelActions[a]() });
  const tray = createTray(context, actions, panel.toggle);
  const refresh = () => (tray.refresh(), panel.refresh());
  void applyLanguage(ctx.config.language, app.getPreferredSystemLanguages()).then(refresh); // the menu is rebuilt in the chosen language once its table has loaded
  ctx.sinks.add(refresh);
  nativeTheme.on("updated", refresh); // the taskbar theme changed
  return { ...tray, refresh, refreshPanel: panel.refresh, dispose: () => (panel.dispose(), tray.dispose()) };
}
