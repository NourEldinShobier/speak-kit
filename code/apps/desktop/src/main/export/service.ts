import { dialog, shell, type BrowserWindow } from "electron";
import { mkdir } from "node:fs/promises";
import { applyReadAs } from "@speakkit/dictation";
import type { Ctx } from "../context";
import type { Api } from "../../shared/ipc";
import { DesktopFault } from "../../shared/errors";
import { exportRunning } from "../../shared/export";
import type { ToastCenter } from "../toasts";
import { ExportJobs, targetFor } from "./jobs";
import { Effect } from "effect";
import { ExportService, runApp, type ExportSlot, type RootRuntime } from "../effect";
import { mp3InWorker } from "./mp3-runner";
import { at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";

type ExportHandlers = Pick<Api, "exportCheck" | "exportStart" | "exportCancel" | "exportReveal" | "pickFolder">;

/** The system's folder dialog, on the app window when there is one. Null when it was closed. */
async function chooseFolder(w: BrowserWindow | null, defaultPath: string): Promise<string | null> {
  const opts = { defaultPath, properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] };
  const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

/** What the automation host needs of the exports: a job from an explicit path, which replaces a file that is already there, and a look at a job. */
function automationJobs(ctx: Ctx, jobs: ExportJobs) {
  return {
    start: async (o: { text: string; dir: string; name: string; format: "wav" | "mp3" }) => {
      await mkdir(o.dir, { recursive: true });
      return jobs.start({ ...o, voice: ctx.config.voice, speed: ctx.config.speed, mp3Kbps: ctx.config.exportPrefs.mp3Kbps, conflict: "replace" });
    },
    view: (id: string) => jobs.views.find((v) => v.id === id),
  };
}

/** Runs `f` on the export jobs service. */
const withExports = <A, E, R>(f: (s: typeof ExportService.Service) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    return yield* f(yield* ExportService);
  });

/** The IPC methods of the exports. */
function exportHandlers(ctx: Ctx, rt: RootRuntime, parent: () => BrowserWindow | null): ExportHandlers {
  return {
    exportCheck: (dir, name, format) => targetFor(dir || ctx.state.exportDir, name, format),
    exportStart: async (o) => {
      const dir = o.dir || ctx.state.exportDir;
      await mkdir(dir, { recursive: true });
      ctx.patchConfig({ exportPrefs: { format: o.format, mp3Kbps: o.mp3Kbps, folder: dir === ctx.state.exportDir ? "" : dir } });
      return runApp(
        rt,
        withExports((s) => s.start({ ...o, dir })),
      );
    },
    exportCancel: (id) =>
      runApp(
        rt,
        withExports((s) => s.cancel(id)),
      ),
    exportReveal: async (path, open) => {
      // Only files this session exported: the renderer cannot make the main process open arbitrary paths.
      if (!ctx.state.exports.some((e) => e.path === path)) throw new DesktopFault({ code: "not-exported" });
      if (open) await shell.openPath(path);
      else shell.showItemInFolder(path);
    },
    pickFolder: async (current) => chooseFolder(parent(), current || ctx.state.exportDir),
  };
}

/** Exports for the app: the job runner wired to the server, the state stream, toasts and the folder picker. */
export function createExports(ctx: Ctx, toasts: ToastCenter, o: { parent: () => BrowserWindow | null; workerFile: URL; onChange: () => void; runtime: RootRuntime; slot: ExportSlot }) {
  const jobs = new ExportJobs({
    server: ctx.server,
    spoken: (s) => applyReadAs(s, ctx.config.dictation.readAs),
    mp3: mp3InWorker(o.workerFile),
    onChange: (views) => {
      ctx.state.exports = views.map((v) => ({ ...v }));
      o.onChange();
      ctx.publish();
    },
    onDone: (v) => {
      ctx.addActivity({ kind: "export", title: at("toast.exportTitle"), body: at("toast.exportSaved", { name: v.name }) });
      toasts.notify({
        event: "export-done",
        taskKey: v.id,
        title: at("toast.exportTitle"),
        body: at("toast.exportBody", { name: v.name }),
        onClick: () => v.path && shell.showItemInFolder(v.path),
      });
    },
  });

  const rt = o.runtime; // the root runtime owns the jobs once bound: disposing it cancels every running export
  o.slot.bind(jobs);

  const handlers = exportHandlers(ctx, rt, o.parent);

  return {
    handlers,
    ...automationJobs(ctx, jobs),
    runningCount: () => ctx.state.exports.filter(exportRunning).length,
    cancelAll: async () => jobs.cancelAll(),
    // Automation starts jobs without the runtime; the runtime itself is disposed once, on quit.
    dispose: async () => jobs.cancelAll(),
  };
}
