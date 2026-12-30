import { mkdtemp, readdir, rm } from "node:fs/promises";
import type * as FsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { createMeetingStore } from "./store";

const s = vi.hoisted(() => ({ opened: [] as string[], closed: [] as string[] }));

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof FsPromises>();
  return {
    ...real,
    open: async (file: string, flags: string) => {
      if (file.includes("others")) throw Object.assign(new Error("denied"), { code: "EACCES" });
      const h = await real.open(file, flags);
      s.opened.push(file);
      const close = h.close.bind(h);
      h.close = () => (s.closed.push(file), close());
      return h;
    },
  };
});

it("closes the first track and removes the folder when the second cannot be opened", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sk-store-"));
  try {
    await expect(createMeetingStore(dir).create("T", 1)).rejects.toThrow("denied");
    expect(s.opened).toHaveLength(1);
    expect(s.closed).toEqual(s.opened);
    expect(await readdir(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});
