import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/home/u" } }));
const fail = vi.hoisted(() => ({ rename: null as null | ((from: string, to: string) => string | null) }));
vi.mock("node:fs/promises", async (orig) => {
  const real = await orig<typeof import("node:fs/promises")>();
  return {
    ...real,
    rename: async (from: string, to: string) => {
      const code = fail.rename?.(from, to);
      if (code) throw Object.assign(new Error("x"), { code });
      return real.rename(from, to);
    },
  };
});
const { ExtensionSwapError, compareVersions, recoverExtensionDir, syncExtension } = await import("./extension-folder");
const { getOnDiskVersion } = await import("./extension-disk");

let root: string;
const manifest = (version: string) => JSON.stringify({ manifest_version: 3, version });
async function put(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
}
const read = (p: string) => readFile(p, "utf8");
beforeEach(async () => {
  fail.rename = null;
  root = await mkdtemp(path.join(os.tmpdir(), "sk-swap-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("compareVersions", () => {
  it("orders dotted numbers", () => {
    expect(compareVersions("0.7.0", "0.10.0")).toBeLessThan(0);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("2.0.0", "1.9.9")).toBeGreaterThan(0);
  });
});

describe("syncExtension swap", () => {
  it("replaces an older folder, keeps pairing.json and leaves no sibling folders", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "d", "extension");
    await put(src, { "manifest.json": manifest("0.8.0"), "new.js": "n" });
    await put(dest, { "manifest.json": manifest("0.7.0"), "old.js": "o", "pairing.json": '{"port":1}' });
    expect(await syncExtension(src, dest)).toBe(true);
    expect((await readdir(dest)).sort()).toEqual(["manifest.json", "new.js", "pairing.json"]);
    expect(await read(path.join(dest, "pairing.json"))).toBe('{"port":1}');
    expect((await readdir(path.dirname(dest))).sort()).toEqual(["extension"]);
  });

  it("keeps a newer folder when the app is older (no downgrade)", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "extension");
    await put(src, { "manifest.json": manifest("0.7.0") });
    await put(dest, { "manifest.json": manifest("0.9.0") });
    expect(await syncExtension(src, dest)).toBe(false);
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.9.0");
  });

  it("refuses a copy that does not read back as the bundled version and keeps the old folder", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "extension");
    await put(src, { "manifest.json": "{ broken" });
    await put(dest, { "manifest.json": manifest("0.7.0") });
    await expect(syncExtension(src, dest)).rejects.toMatchObject({ code: "no-source" });
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.7.0");
  });

  it("locked files: the first rename fails, the old folder stays whole, nothing is left beside it", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "extension");
    await put(src, { "manifest.json": manifest("0.8.0") });
    await put(dest, { "manifest.json": manifest("0.7.0"), "x.js": "x" });
    fail.rename = (from) => (from === dest ? "EBUSY" : null);
    const err = await syncExtension(src, dest).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExtensionSwapError);
    expect(err).toMatchObject({ code: "locked", errno: "EBUSY" });
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.7.0");
    expect(await readdir(root)).not.toContain("extension.new");
  });

  it("rolls back when the second rename fails", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "extension");
    await put(src, { "manifest.json": manifest("0.8.0") });
    await put(dest, { "manifest.json": manifest("0.7.0") });
    fail.rename = (from) => (from.endsWith(".new") ? "EPERM" : null);
    await expect(syncExtension(src, dest)).rejects.toMatchObject({ code: "locked" });
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.7.0");
    expect((await readdir(root)).sort()).toEqual(["extension", "src"]);
  });

  it("interrupted swap (killed between the renames): the old folder comes back and the next sync finishes", async () => {
    const src = path.join(root, "src"),
      dest = path.join(root, "extension");
    await put(src, { "manifest.json": manifest("0.8.0") });
    await put(`${dest}.old`, { "manifest.json": manifest("0.7.0"), "pairing.json": "{}" });
    await put(`${dest}.new`, { "manifest.json": manifest("0.8.0"), "half.js": "" });
    await recoverExtensionDir(dest);
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.7.0");
    expect(await readdir(root)).not.toContain("extension.new");
    await put(`${dest}.new`, { "manifest.json": "partial" });
    expect(await syncExtension(src, dest)).toBe(true);
    expect(await read(path.join(dest, "manifest.json"))).toContain("0.8.0");
    expect(await read(path.join(dest, "pairing.json"))).toBe("{}");
  });

  it("two folders (stable and legacy) each get the same build independently", async () => {
    const src = path.join(root, "src");
    await put(src, { "manifest.json": manifest("0.8.0") });
    const a = path.join(root, "a"),
      b = path.join(root, "b");
    await put(b, { "manifest.json": manifest("0.7.0") });
    expect(await Promise.all([syncExtension(src, a), syncExtension(src, b)])).toEqual([true, true]);
    expect(getOnDiskVersion()).toBeUndefined(); // only startExtensionFolder publishes it
  });
});
