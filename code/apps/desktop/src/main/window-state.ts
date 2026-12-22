// Keeps window size, position and maximized state across restarts, and across a window destroyed while in the tray.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Rectangle } from "electron";

export interface SavedWindow {
  bounds: Rectangle;
  maximized: boolean;
  visible: boolean;
}
export type SavedState = Partial<Record<string, SavedWindow>>;

const FILE = "window-state.json";
const DEBOUNCE_MS = 500;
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

/** The saved bounds moved and shrunk to lie inside the display they overlap most; undefined when they touch none (a monitor may have gone). */
export function fitBounds(b: Rectangle, areas: readonly Rectangle[]): Rectangle | undefined {
  const overlap = (a: Rectangle) =>
    Math.max(0, Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x)) * Math.max(0, Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y));
  const area = [...areas].sort((p, q) => overlap(q) - overlap(p))[0];
  if (!area || overlap(area) === 0) return undefined;
  const width = Math.min(b.width, area.width);
  const height = Math.min(b.height, area.height);
  return {
    x: Math.max(area.x, Math.min(b.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(b.y, area.y + area.height - height)),
    width,
    height,
  };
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

/** Synchronous, so the save made on close is on disk before the app exits; the rename leaves no half-written file. */
function writeState(key: string, w: SavedWindow): void {
  cache = { ...cache, [key]: w };
  if (!dir) return;
  const file = path.join(dir, FILE);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(cache));
    renameSync(`${file}.tmp`, file);
  } catch (e) {
    console.error("[window-state] could not save the window", e);
  }
}

interface Trackable {
  getNormalBounds(): Rectangle;
  isMaximized(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  isDestroyed(): boolean;
  on(event: string, cb: () => void): unknown;
}

interface TrackOptions {
  /** False while the window must not be saved (setup). */
  tracked?(): boolean;
  /** A restored maximized state not yet applied, because the window has not been shown. */
  maximizePending?(): boolean;
}

/** Saves the window's bounds, maximized and visible state while it lives: debounced, and at once on close. */
export function trackWindow(w: Trackable, key: string, o: TrackOptions = {}): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    if (w.isDestroyed() || o.tracked?.() === false) return;
    // A minimized window does not say it is maximized: keep what was saved before.
    const maximized = !!o.maximizePending?.() || (w.isMinimized() ? !!cache[key]?.maximized : w.isMaximized());
    writeState(key, { bounds: w.getNormalBounds(), maximized, visible: w.isVisible() });
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, DEBOUNCE_MS);
  };
  for (const e of ["move", "resize", "maximize", "unmaximize", "show", "hide"]) w.on(e, later);
  w.on("close", save);
}
