// The app's own events: a second launch, deep links, the Dock icon and the quit steps.
import { app } from "electron";
import { findDeepLink, type DeepLink } from "../shared/deeplink";
import type { setupDesktop } from "./desktop";
import { flushBeforeQuit } from "./dictation";
import type { makeRootRuntime } from "./effect";
import type { claimInstance } from "./instance";
import type { initLog } from "./log";
import type { MainWindow } from "./main-window";
import type { ServerRuntime } from "./server-lifecycle";

interface AppEventDeps {
  instance: Awaited<ReturnType<typeof claimInstance>>;
  mainWindow: MainWindow;
  desktop(): ReturnType<typeof setupDesktop> | null;
  runtime: ServerRuntime;
  root: ReturnType<typeof makeRootRuntime>;
  log: ReturnType<typeof initLog>;
  onDeepLink(link: DeepLink): void;
}

/** Saves what is still unsaved before the app goes. */
function registerQuitEvents(d: AppEventDeps): void {
  const { mainWindow, runtime, root, log } = d;
  let notesAsked: Promise<void> | undefined;
  let notesSaved = false;
  app.on("before-quit", (e) => {
    mainWindow.quitting = true;
    // What was typed in a meeting's notes a moment ago is still in the window: it is saved first.
    const desktop = d.desktop();
    if (desktop && !notesSaved) {
      e.preventDefault();
      notesAsked ??= desktop.meetings.flushNotes().finally(() => {
        notesSaved = true;
        app.quit();
      });
      return;
    }
    // A meeting that is running or still being added, or notes on their way to the disk: all saved before any window goes away.
    if (desktop?.meetings.active() || desktop?.meetings.pending()) {
      e.preventDefault();
      void desktop.meetings.shutdown().finally(() => app.quit());
    }
  });
  app.on("window-all-closed", () => {
    // With a tray icon the app stays alive in it; on Windows without one nothing could bring a window back, so the app ends (macOS keeps living in the Dock and menu bar).
    if (process.platform === "win32" && d.desktop()?.trayMissing()) app.quit();
  });
  let cleaned = false;
  let flushed = false;
  app.on("will-quit", (e) => {
    // The last dictation may still be being saved: hold the quit for it (at most 3 s), then quit again.
    const desktop = d.desktop();
    if (!flushed && desktop) {
      flushed = true;
      return flushBeforeQuit(e, { flush: () => desktop.flushDictation(), resume: () => app.quit(), warn: (t, d) => log.warn(t, d) });
    }
    if (cleaned) return;
    cleaned = true;
    desktop?.dispose();
    void runtime.shutdown().finally(() => root.dispose());
  });
}

/** `launchLink` is a link that arrived before the app was ready; `booted` says the first window has been decided. */
export function registerAppEvents(d: AppEventDeps): { launchLink(): DeepLink | null; booted(): void } {
  const { instance, mainWindow, onDeepLink } = d;
  app.on("second-instance", (...a) => {
    const argv = a[1];
    if (instance.onSecondLaunch(argv, a[3], () => mainWindow.quit())) return;
    const link = findDeepLink(argv);
    if (link) onDeepLink(link);
    else mainWindow.show();
  });
  // macOS delivers speakkit:// links as open-url events, also at launch, before the app is ready.
  let launchLink: DeepLink | null = null;
  app.on("open-url", (e, url) => {
    e.preventDefault();
    const link = findDeepLink([url]);
    if (!link) return;
    if (app.isReady()) onDeepLink(link);
    else launchLink = link;
  });
  // Dock icon clicked while the window is hidden to the menu bar (the activation at launch must not defeat --hidden).
  let booted = false;
  app.on("activate", () => booted && mainWindow.show());
  registerQuitEvents(d);
  return { launchLink: () => launchLink, booted: () => void (booted = true) };
}
