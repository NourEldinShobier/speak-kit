import { mkdtemp, open, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { nodeFs } from "../src";

let dir = "";
beforeAll(async () => void (dir = await mkdtemp(path.join(tmpdir(), "sk-tr-"))));
afterAll(() => rm(dir, { recursive: true, force: true }));

test("writes atomically into new folders, reads, renames, removes", async () => {
  const fs = nodeFs();
  const file = path.join(dir, "a", "b", "f.txt");
  expect(await fs.read(file)).toBeUndefined();
  expect(await fs.exists(file)).toBe(false);
  await fs.write(file, "one");
  expect(new TextDecoder().decode(await fs.read(file))).toBe("one");
  await fs.write(file, new TextEncoder().encode("two"));
  expect(new TextDecoder().decode(await fs.read(file))).toBe("two");
  expect(await readdir(path.dirname(file))).toEqual(["f.txt"]); // no temporary file is left
  const moved = path.join(dir, "c", "g.txt");
  await fs.rename(file, moved);
  expect(await fs.exists(file)).toBe(false);
  expect(await fs.exists(moved)).toBe(true);
  await fs.remove(moved);
  await fs.remove(moved); // already gone: fine
  expect(await fs.exists(moved)).toBe(false);
});

test("replaces a file that something else has open for a moment", async () => {
  const fs = nodeFs();
  const file = path.join(dir, "read.json");
  await fs.write(file, "old");
  const reader = await open(file, "r"); // Windows refuses the replacement until this is closed
  const written = fs.write(file, "new");
  await new Promise((r) => setTimeout(r, 60));
  await reader.close();
  await written;
  expect(new TextDecoder().decode(await fs.read(file))).toBe("new");
});

test("a read error other than a missing file is thrown, and a failed write leaves no temporary file", async () => {
  const fs = nodeFs();
  await expect(fs.read(dir)).rejects.toThrow(); // a folder is not a file
  const blocker = path.join(dir, "blocker");
  await writeFile(blocker, "x");
  await expect(fs.write(path.join(blocker, "inside.txt"), "y")).rejects.toThrow();
  expect((await readdir(dir)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
});
