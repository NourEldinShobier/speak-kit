import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { DownloadError } from "@speakkit/engine";

vi.mock("electron", () => ({ shell: {}, dialog: {} }));

import { checkModelsFolder, createRepair, createSystemDialogHandlers, dialogForFailure, setRepairer, setSystemDialogSink, type FailedModel } from "./system-dialogs";
import type { SystemDialogEvent } from "../shared/system-dialog";

const m: FailedModel = { id: "chatterbox", name: "Chatterbox", bytes: 2.4e9, sha256: "3f9a" };
const fail = (kind: DownloadError["kind"]) => new DownloadError({ kind, host: "", keptBytes: 0, message: "x" });

describe("dialogForFailure", () => {
  it("a full drive is K3 with the bytes needed and free", async () => {
    const ev = await dialogForFailure(fail("disk"), m, { modelsDir: "E:\\models", free: async () => 1.1e9 });
    expect(ev).toMatchObject({ kind: "disk-full", model: "Chatterbox", needBytes: 2.4e9, freeBytes: 1.1e9 });
  });
  it("a disk error with room left (permissions) opens nothing", async () => {
    expect(await dialogForFailure(fail("disk"), m, { modelsDir: "E:\\models", free: async () => 9e9 })).toBeNull();
    expect(await dialogForFailure(fail("disk"), m, { modelsDir: "E:\\models", free: async () => null })).toBeNull();
  });
  it("a bad checksum is K4 and other failures open nothing", async () => {
    expect(await dialogForFailure(fail("checksum"), m, { modelsDir: "d" })).toMatchObject({ kind: "model-checksum", modelId: "chatterbox", expected: "3f9a", got: null });
    const withHash = new DownloadError({ kind: "checksum", host: "", keptBytes: 0, message: "x", gotSha256: "b81c" });
    expect(await dialogForFailure(withHash, m, { modelsDir: "d" })).toMatchObject({ expected: "3f9a", got: "b81c" });
    expect(await dialogForFailure(fail("unreachable"), m, { modelsDir: "d" })).toBeNull();
    expect(await dialogForFailure(new Error("x"), m, { modelsDir: "d" })).toBeNull();
  });
});

describe("repair", () => {
  const make = (installed: boolean, failure?: unknown) => {
    const events: SystemDialogEvent[] = [];
    setSystemDialogSink((e) => events.push(e));
    let onChange: (l: { id: string; fraction: number; etaSeconds?: number }[]) => void = () => undefined;
    const calls: string[] = [];
    const r = createRepair({
      catalog: () => [m],
      modelsDir: "d",
      remove: async () => void calls.push("remove"),
      download: async () => {
        calls.push("download");
        onChange([{ id: "chatterbox", fraction: 0.5, etaSeconds: 20 }]);
      },
      installed: async () => installed,
      failure: () => failure,
      transfers: { onChange: (cb) => ((onChange = cb), () => undefined) },
      cancel: (id) => void calls.push(`cancel ${id}`),
      free: async () => 1e9,
    });
    return { r, events, calls };
  };
  it("deletes, downloads, reports progress and ends done", async () => {
    const { r, events, calls } = make(true);
    await r.repair("chatterbox");
    expect(calls).toEqual(["remove", "download"]);
    expect(events.map((e) => (e.kind === "model-repair-progress" ? e.state : e.kind))).toEqual(["running", "running", "done"]);
    expect(events[1]).toMatchObject({ doneBytes: 1.2e9, secondsLeft: 20 });
  });
  it("a repair that fails again throws the typed error", async () => {
    const { r } = make(false, fail("disk"));
    await expect(r.repair("chatterbox")).rejects.toMatchObject({ code: "disk-full" });
  });
  it("cancel only reaches a repair that runs", async () => {
    const { r, calls } = make(true);
    r.cancel("chatterbox");
    expect(calls).toEqual([]);
  });
  it("the handlers call the repairer and store a chosen folder", async () => {
    const { r, calls } = make(true);
    setRepairer(r);
    const saved: string[] = [];
    const h = createSystemDialogHandlers({ pickFolder: async () => "E:\\m", checkFolder: async () => undefined, saveModelsFolder: async (d) => void saved.push(d) });
    await h.repairModel("chatterbox");
    expect(calls).toContain("download");
    expect(await h.chooseModelsFolder()).toBe("E:\\m");
    expect(saved).toEqual(["E:\\m"]);
  });
});

describe("checkModelsFolder", () => {
  const ok = { readOnly: async () => false, free: async () => 5e9 };
  const dir = () => mkdtempSync(join(tmpdir(), "sk-models-"));
  it("accepts a writable folder with room and leaves it empty", async () => {
    const d = dir();
    await checkModelsFolder(d, ok);
    expect(readdirSync(d)).toEqual([]);
  });
  it("refuses the read-only dev folder, a file and a full drive with the typed error", async () => {
    await expect(checkModelsFolder(dir(), { ...ok, readOnly: async () => true })).rejects.toMatchObject({ code: "models-folder-invalid", error: { args: { reason: "read-only" } } });
    const f = join(dir(), "file");
    writeFileSync(f, "x");
    await expect(checkModelsFolder(f, ok)).rejects.toMatchObject({ error: { args: { reason: "not-writable" } } });
    await expect(checkModelsFolder(dir(), { ...ok, free: async () => 1e6 })).rejects.toMatchObject({ error: { args: { reason: "no-space", freeBytes: 1e6 } } });
  });
});
