import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/home/u" } }));
const { PAIRING_FILE, legacyExtensionDirs, pairingWriter, stableExtensionDir, syncExtension, writePairing } = await import("./extension-folder");

let root: string;
const manifest = (version: string) => JSON.stringify({ manifest_version: 3, version });
async function put(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
}
beforeEach(async () => void (root = await mkdtemp(path.join(os.tmpdir(), "sk-ext-"))));
afterEach(() => rm(root, { recursive: true, force: true }));

describe("stableExtensionDir", () => {
  it("is per user: LOCALAPPDATA on Windows, Application Support on macOS", () => {
    expect(stableExtensionDir({ env: { LOCALAPPDATA: "C:\\L" }, platform: "win32", home: "C:\\H", userData: "C:\\U", packaged: true })).toBe(path.join("C:\\L", "SpeakKit", "extension"));
    expect(stableExtensionDir({ env: {}, platform: "darwin", home: "/Users/u", userData: "/U", packaged: true })).toBe(
      path.join("/Users/u", "Library", "Application Support", "SpeakKit", "extension"),
    );
  });
  it("does not depend on the data folder", () => {
    const env = { LOCALAPPDATA: "C:\\L" };
    expect(stableExtensionDir({ env, platform: "win32", home: "C:\\H", userData: "C:\\a", packaged: true })).toBe(
      stableExtensionDir({ env, platform: "win32", home: "C:\\H", userData: "C:\\b", packaged: true }),
    );
  });
  it("an unpackaged run keeps its own copy, never the installed app's", () => {
    expect(stableExtensionDir({ env: { LOCALAPPDATA: "C:\\L" }, platform: "win32", home: "C:\\H", userData: "C:\\dev", packaged: false })).toBe(path.join("C:\\dev", "extension"));
  });
  it("an isolated run keeps its own copy under its data folder", () => {
    expect(stableExtensionDir({ env: { SPEAKKIT_USER_DATA: "x", LOCALAPPDATA: "C:\\L" }, platform: "win32", home: "C:\\H", userData: "C:\\sandbox" })).toBe(path.join("C:\\sandbox", "extension"));
  });
});

describe("legacyExtensionDirs", () => {
  it("is empty for an isolated run", async () => {
    expect(await legacyExtensionDirs({ env: { SPEAKKIT_USER_DATA: "x" }, userData: path.join(root, "ud"), from: root, packaged: false })).toEqual([]);
  });
  it("packaged: only the data folder's copy", async () => {
    expect(await legacyExtensionDirs({ env: {}, userData: path.join(root, "ud"), from: root, packaged: true })).toEqual([path.join(root, "ud", "extension")]);
  });
  it("a source run also lists the sandbox copies of the sibling worktrees and the main checkout", async () => {
    const wt = path.join(root, "tmp", "wt");
    await mkdir(path.join(wt, "a", "code", "apps"), { recursive: true });
    await mkdir(path.join(wt, "b"), { recursive: true });
    const got = await legacyExtensionDirs({ env: {}, userData: path.join(root, "ud"), from: path.join(wt, "a", "code", "apps"), packaged: false });
    expect(got).toEqual([
      path.join(root, "ud", "extension"),
      path.join(root, "tmp", "dev-data", "extension"),
      path.join(wt, "a", "tmp", "dev-data", "extension"),
      path.join(wt, "b", "tmp", "dev-data", "extension"),
    ]);
  });
});

describe("syncExtension", () => {
  it("copies on first run, skips the same version, and replaces files when the version changes", async () => {
    const src = path.join(root, "src");
    const dest = path.join(root, "dest");
    await put(src, { "manifest.json": manifest("1.0.0"), "a.js": "a1", "sub/b.js": "b1" });
    expect(await syncExtension(src, dest)).toBe(true);
    expect(await readFile(path.join(dest, "sub", "b.js"), "utf8")).toBe("b1");

    await put(src, { "a.js": "a-changed" });
    expect(await syncExtension(src, dest)).toBe(false);
    expect(await readFile(path.join(dest, "a.js"), "utf8")).toBe("a1");

    await rm(path.join(src, "sub"), { recursive: true });
    await put(src, { "manifest.json": manifest("1.1.0") });
    await writePairing(dest, 47700, "tok");
    expect(await syncExtension(src, dest)).toBe(true);
    expect((await readdir(dest)).sort()).toEqual(["a.js", "manifest.json", PAIRING_FILE]); // sub/ is gone, pairing.json stays
    expect(await readFile(path.join(dest, "a.js"), "utf8")).toBe("a-changed");
  });
  it("always copies when asked (a source run rebuilt under the same version)", async () => {
    const src = path.join(root, "src");
    const dest = path.join(root, "dest");
    await put(src, { "manifest.json": manifest("1.0.0"), "a.js": "1" });
    await syncExtension(src, dest);
    await put(src, { "a.js": "2" });
    expect(await syncExtension(src, dest, { always: true })).toBe(true);
    expect(await readFile(path.join(dest, "a.js"), "utf8")).toBe("2");
  });
});

describe("refreshing a legacy folder", () => {
  it("copies the new build and keeps that folder's pairing.json", async () => {
    const src = path.join(root, "src");
    const old = path.join(root, "old");
    await put(src, { "manifest.json": manifest("2.0.0"), "a.js": "new" });
    await put(old, { "manifest.json": manifest("1.0.0"), "a.js": "old" });
    await writePairing(old, 47700, "tok");
    await syncExtension(src, old, { always: true });
    expect(await readFile(path.join(old, "a.js"), "utf8")).toBe("new");
    expect((await readdir(old)).sort()).toEqual(["a.js", "manifest.json", PAIRING_FILE]);
  });
});

describe("pairing.json", () => {
  it("holds the port and the token under those names", async () => {
    await writePairing(root, 47700, "secret-token");
    expect(JSON.parse(await readFile(path.join(root, PAIRING_FILE), "utf8"))).toEqual({ port: 47700, token: "secret-token" });
    expect(await readdir(root)).toEqual([PAIRING_FILE]); // no temporary file left behind
  });

  it("is rewritten when the port or token changes, not when nothing changed or the server is not up", async () => {
    const write = pairingWriter(root, () => {});
    const read = async () => JSON.parse(await readFile(path.join(root, PAIRING_FILE), "utf8"));
    write(0, "t1");
    write(47700, "");
    await new Promise((r) => setTimeout(r, 30));
    expect(await readdir(root)).toEqual([]);
    write(47700, "t1");
    write(47700, "t1");
    await vi.waitFor(async () => expect(await read()).toEqual({ port: 47700, token: "t1" }));
    write(47701, "t2");
    await vi.waitFor(async () => expect(await read()).toEqual({ port: 47701, token: "t2" }));
  });

  it("reports only an error code, never the token", async () => {
    const seen: string[] = [];
    pairingWriter(path.join(root, "missing", "dir"), (c) => seen.push(c))(47700, "top-secret-token");
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toBe("ENOENT");
    expect(JSON.stringify(seen)).not.toContain("top-secret-token");
  });
});
