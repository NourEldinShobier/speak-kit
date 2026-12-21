// Dev only (pnpm dev): keeps window placement across the restarts the dev runner does, and reloads windows on a preload-only change.
// Nothing here runs unless a Vite dev URL is set in an unpackaged run (see renderer-page.devDir).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Rectangle } from "electron";

export interface SavedWindow {
  bounds: Rectangle;
  maximized: boolean;
  visible: boolean;
}
export type SavedState = Partial<Record<string, SavedWindow>>;

const FILE = "dev-window-state.json";
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Keeps only well-formed entries of a state file's content. */
export function parseState(raw: unknown): SavedState {
  const out: SavedState = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw)) {
    const e = v as Partial<SavedWindow> | null;
    const b = e?.bounds;
    if (b && num(b.x) && num(b.y) && num(b.width) && num(b.height) && b.width > 0 && b.height > 0)
      out[k] = { bounds: { x: b.x, y: b.y, width: b.width, height: b.height }, maximized: e.maximized === true, visible: e.visible !== false };
  }
  return out;
}

/** The saved bounds when they still overlap a display (a monitor may have gone), else undefined. */
export function fitBounds(b: Rectangle, areas: readonly Rectangle[]): Rectangle | undefined {
  const hit = (a: Rectangle) => b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
  return areas.some(hit) ? b : undefined;
}

let dir: string | undefined;
let cache: SavedState = {};

/** Loads the saved windows once at startup; the readers below then answer from memory. */
export async function loadState(folder: string): Promise<void> {
  dir = folder;
  try {
    cache = parseState(JSON.parse(await readFile(path.join(folder, FILE), "utf8")));
  } catch {
    cache = {};
  }
}

export const savedWindow = (key: string): SavedWindow | undefined => cache[key];

let writing: Promise<void> = Promise.resolve();

/** Resolves once every write started so far is on disk. */
export const stateWritten = (): Promise<void> => writing;

/** Writes one after another: two saves close together must not write the same file at once (a reader, or the next write, would see a half-written file). */
function writeState(key: string, w: SavedWindow): void {
  if (!dir) return;
  const folder = dir;
  cache = { ...cache, [key]: w };
  const json = JSON.stringify(cache);
  writing = writing.then(async () => {
    try {
      await mkdir(folder, { recursive: true });
      await writeFile(path.join(folder, FILE), json);
    } catch (e) {
      console.error("[dev-state] could not save the window", e);
    }
  });
}

interface Trackable {
  getNormalBounds(): Rectangle;
  isMaximized(): boolean;
  isVisible(): boolean;
  isDestroyed(): boolean;
  on(event: string, cb: () => void): unknown;
}

/** Saves the window's bounds, maximized and visible state (debounced) while it lives; a killed dev process leaves the last write. */
export function trackWindow(w: Trackable, key: string): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (w.isDestroyed()) return;
      const s = { bounds: w.getNormalBounds(), maximized: w.isMaximized(), visible: w.isVisible() };
      writeState(key, s);
      process.stdout.write(`[dev-state] saved ${key} ${s.bounds.x},${s.bounds.y} ${s.bounds.width}x${s.bounds.height}${s.maximized ? " maximized" : ""}${s.visible ? "" : " hidden"}\n`);
    }, 200);
  };
  for (const e of ["move", "resize", "maximize", "unmaximize", "show", "hide"]) w.on(e, save);
}

/** Runner messages: "reload" reloads every window (a preload-only rebuild, so the app keeps running). */
export function listenDevReload(windows: () => { webContents: { reload(): void } }[]): void {
  process.on("message", (m) => {
    if (m !== "reload") return;
    for (const w of windows()) w.webContents.reload();
    process.stdout.write("[dev] preload rebuilt, windows reloaded\n");
  });
}
