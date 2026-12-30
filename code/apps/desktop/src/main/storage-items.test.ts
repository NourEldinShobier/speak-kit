import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { SpeechModelsView } from "../shared/speech-models/contract";
import { deleteStorageItem, listStorageItems, type StorageItemDeps } from "./storage-items";

let dir: string;
const file = async (...p: string[]) => {
  await mkdir(path.join(dir, ...p.slice(0, -1)), { recursive: true });
  await writeFile(path.join(dir, ...p), "1234");
};
const exists = (...p: string[]) =>
  stat(path.join(dir, ...p)).then(
    () => true,
    () => false,
  );

const model = (id: string, inUse = false) => ({ id, name: id, diskBytes: 10, inUse });

function deps(over: Partial<StorageItemDeps> = {}) {
  const remove = vi.fn(async () => undefined);
  const view = { models: [model("fast", true), model("big"), model("ruled")], writer: { id: "w", name: "Writer", diskBytes: 5 } } as unknown as SpeechModelsView;
  const d: StorageItemDeps = {
    dataDir: dir,
    modelsDir: path.join(dir, "models"),
    speech: { refreshDisk: async () => undefined, view: () => view, remove },
    neededModels: () => ["ruled"],
    writerWanted: () => true,
    exporting: () => false,
    ...over,
  };
  return { d, remove };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sk-storage-"));
  await file("models", "onnx-community", "voice.onnx");
  await file("exports", "a.mp3");
  await file("library", "keep.txt");
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("free up space", () => {
  it("marks the model in use, rule models, the writer in use and the voice model", async () => {
    const states = Object.fromEntries((await listStorageItems(deps().d)).map((i) => [i.id, i.state]));
    expect(states).toEqual({ "speech:fast": "in-use", "speech:big": "free", "speech:ruled": "in-use", "writer:w": "in-use", voice: "default", exports: "free" });
  });

  it("refuses in-use, default and unknown items, and never takes a path", async () => {
    const { d, remove } = deps();
    for (const id of ["speech:fast", "speech:ruled", "writer:w", "voice", "library", "../library", path.join(dir, "library")]) await expect(deleteStorageItem(d, id)).rejects.toThrow();
    expect(remove).not.toHaveBeenCalled();
    expect(await exists("library", "keep.txt")).toBe(true);
    expect(await exists("models", "onnx-community", "voice.onnx")).toBe(true);
  });

  it("deletes one free model or one cache and nothing else", async () => {
    const { d, remove } = deps();
    await deleteStorageItem(d, "speech:big");
    expect(remove).toHaveBeenCalledExactlyOnceWith("big");
    await deleteStorageItem(d, "exports");
    expect(await exists("exports")).toBe(false);
    expect(await exists("library", "keep.txt")).toBe(true);
  });

  it("keeps the exports while one is running", async () => {
    await expect(deleteStorageItem(deps({ exporting: () => true }).d, "exports")).rejects.toThrow();
    expect(await exists("exports", "a.mp3")).toBe(true);
  });
});
