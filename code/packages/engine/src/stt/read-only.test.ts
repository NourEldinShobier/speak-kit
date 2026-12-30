import { mkdtemp, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { downloadModel } from "./download";
import { adoptFound, deleteModelFiles, importModelFile } from "./model-files";
import { ModelsReadOnlyError, canonical, isModelsReadOnly, setModelsReadOnly } from "./read-only";

const file = { file: "m.bin", url: "http://x/m.bin", bytes: 3, sha256: "0".repeat(64) };
let dir = "";
afterEach(async () => {
  if (dir) await setModelsReadOnly(dir, false);
});

describe("read-only models folder", () => {
  it("refuses download, import, adopt and delete and writes nothing", async () => {
    dir = await mkdtemp(join(tmpdir(), "ro-"));
    await mkdir(join(dir, "stt"));
    await writeFile(join(dir, "stt", "keep.bin"), "abc");
    const src = join(dir, "..", "ro-src.bin");
    await writeFile(src, "abc");
    await setModelsReadOnly(dir);
    let fetched = false;
    const fetch = (async () => ((fetched = true), new Response("abc"))) as typeof globalThis.fetch;
    await expect(downloadModel(file, join(dir, "stt", "m.bin"), { fetch })).rejects.toBeInstanceOf(ModelsReadOnlyError);
    await expect(importModelFile({ modelsDir: dir, source: src })).rejects.toBeInstanceOf(ModelsReadOnlyError);
    await expect(adoptFound(dir, { path: src } as never, file)).rejects.toBeInstanceOf(ModelsReadOnlyError);
    await expect(deleteModelFiles(dir, { file: "keep.bin" })).rejects.toThrow("Speech model missing. Install it from the installed Speak Kit app.");
    expect(fetched).toBe(false);
    expect(await readdir(join(dir, "stt"))).toEqual(["keep.bin"]);
  });

  it("sees a folder through a symlink and a not-yet-created child", async () => {
    dir = await mkdtemp(join(tmpdir(), "ro-"));
    const link = `${dir}-link`;
    await symlink(dir, link, "junction");
    await setModelsReadOnly(dir);
    expect(await isModelsReadOnly(join(link, "stt", "new.bin"))).toBe(true);
    expect(await canonical(join(dir, "a", "b"))).toBe(await canonical(join(link, "a", "b")));
  });
});
