import { rm } from "node:fs/promises";
import path from "node:path";
import type { SpeechModelsView } from "../shared/speech-models/contract";
import type { StorageItem } from "../shared/storage-items";
import { dirSize, downloadDirs } from "./downloads";

/** Where the reading voice model sits inside the models folder (the Hugging Face cache layout). */
const VOICE_DIR = "onnx-community";

export interface StorageItemDeps {
  /** The data folder; the caches to delete sit directly inside it. */
  dataDir: string;
  modelsDir: string;
  speech: { refreshDisk(): Promise<unknown>; view(): SpeechModelsView; remove(id: string): Promise<unknown> };
  /** Models that dictation needs besides the selected one: language and app rules, a switch that is running. */
  neededModels(): readonly string[];
  writerWanted(): boolean;
  exporting(): boolean;
  remove?: typeof rm;
}

async function speechItems(d: StorageItemDeps): Promise<StorageItem[]> {
  await d.speech.refreshDisk();
  const v = d.speech.view();
  const needed = new Set(d.neededModels());
  const items: StorageItem[] = v.models
    .filter((m) => m.diskBytes > 0)
    .map((m) => ({ id: `speech:${m.id}`, kind: "speech", name: m.name, bytes: m.diskBytes, state: m.inUse || needed.has(m.id) || m.transfer ? "in-use" : "free" }));
  const w = v.writer;
  if (w.diskBytes > 0) items.push({ id: `writer:${w.id}`, kind: "writer", name: w.name, bytes: w.diskBytes, state: d.writerWanted() || w.transfer ? "in-use" : "free" });
  return items;
}

async function cacheItem(d: StorageItemDeps, kind: "exports" | "ocr"): Promise<StorageItem[]> {
  const bytes = await dirSize(downloadDirs(d.dataDir, d.modelsDir)[kind]);
  return bytes ? [{ id: kind, kind, bytes, state: kind === "exports" && d.exporting() ? "in-use" : "free" }] : [];
}

/** What can be listed: only the model folders the app knows and its two caches. */
export async function listStorageItems(d: StorageItemDeps): Promise<StorageItem[]> {
  const voice = await dirSize(path.join(d.modelsDir, VOICE_DIR));
  return [
    ...(await speechItems(d)),
    // One model holds every voice, the default one included, so it stays.
    ...(voice ? [{ id: "voice", kind: "voice", bytes: voice, state: "default" } satisfies StorageItem] : []),
    ...(await cacheItem(d, "exports")),
    ...(await cacheItem(d, "ocr")),
  ];
}

/** Deletes one listed item and returns the new list. The id is looked up in a fresh list, never turned into a path. */
export async function deleteStorageItem(d: StorageItemDeps, id: string): Promise<StorageItem[]> {
  const item = (await listStorageItems(d)).find((i) => i.id === id);
  if (!item) throw new Error("That item is not on this computer.");
  if (item.state !== "free") throw new Error("That item is in use and stays.");
  if (item.kind === "speech" || item.kind === "writer") await d.speech.remove(item.id.slice(item.kind.length + 1));
  else if (item.kind !== "voice") await (d.remove ?? rm)(downloadDirs(d.dataDir, d.modelsDir)[item.kind], { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  return listStorageItems(d);
}
