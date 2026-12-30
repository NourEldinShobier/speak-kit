import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { archiveMain, createRunWriter, pruneRuns, runFileName } from "./log-files";

const MB = 1024 * 1024;

describe("runFileName", () => {
  it("uses the run id when there is one, made safe for a file name", () => {
    expect(runFileName("2026-01-02T03-04-05Z", new Date(0))).toBe("run-2026-01-02T03-04-05Z.ndjson");
    expect(runFileName("a/b:c", new Date(0))).toBe("run-a-b-c.ndjson");
  });
  it("falls back to the start time", () => {
    expect(runFileName(undefined, new Date("2026-01-02T03:04:05.678Z"))).toBe("run-2026-01-02T03-04-05-678Z.ndjson");
    expect(runFileName("", new Date(0))).toBe("run-1970-01-01T00-00-00-000Z.ndjson");
  });
});

describe("pruneRuns", () => {
  const run = (i: number, size = 1) => ({ name: `run-${String(i).padStart(2, "0")}.ndjson`, size, modified: i });

  it("keeps the newest 20 files", () => {
    const files = Array.from({ length: 25 }, (_, i) => run(i));
    const drop = pruneRuns(files, "run-24.ndjson");
    expect(drop).toHaveLength(5);
    expect(drop.sort()).toEqual(["run-00.ndjson", "run-01.ndjson", "run-02.ndjson", "run-03.ndjson", "run-04.ndjson"]);
  });

  it("keeps the newest files that fit in 20 MB", () => {
    const files = [run(1, 8 * MB), run(2, 8 * MB), run(3, 8 * MB)];
    expect(pruneRuns(files, "run-03.ndjson")).toEqual(["run-01.ndjson"]);
  });

  it("never lists the file being written, and ignores other files", () => {
    const files = [run(1, 30 * MB), { name: "main.log", size: 99 * MB, modified: 0 }];
    expect(pruneRuns(files, "run-01.ndjson")).toEqual([]);
  });
});

describe("archiveMain", () => {
  const file = (cropped: number[]) => ({ toString: () => path.join("logs", "main.log"), crop: (n: number) => void cropped.push(n) });

  it("moves the log to main.old.log", () => {
    const moves: string[][] = [];
    archiveMain(file([]), MB, { rename: (a, b) => void moves.push([a, b]), say: () => undefined });
    expect(moves).toEqual([[path.join("logs", "main.log"), path.join("logs", "main.old.log")]]);
  });

  it("cuts the log down and says why when Windows holds the file (EBUSY, EPERM)", () => {
    for (const code of ["EBUSY", "EPERM"]) {
      const cropped: number[] = [];
      const said: string[] = [];
      archiveMain(file(cropped), MB, {
        rename: () => {
          throw Object.assign(new Error("locked"), { code });
        },
        say: (l) => void said.push(l),
      });
      expect(cropped).toEqual([MB / 4]);
      expect(said).toHaveLength(1);
      expect(said[0]).toContain(code);
    }
  });
});

describe("createRunWriter", () => {
  it("appends lines in order, creating the folder", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "runlog-"));
    try {
      const w = createRunWriter(path.join(base, "logs", "run-x.ndjson"), () => undefined);
      w.write('{"a":1}');
      w.write('{"a":2}');
      await w.flush();
      expect((await readFile(w.file, "utf8")).split("\n")).toEqual(['{"a":1}', '{"a":2}', ""]);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("stops at the size limit with one log.truncated line", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "runlog-"));
    try {
      const w = createRunWriter(path.join(base, "run-x.ndjson"), () => undefined, 30);
      for (let i = 0; i < 10; i++) w.write("0123456789");
      await w.flush();
      const lines = (await readFile(w.file, "utf8")).trim().split("\n");
      expect(lines.at(-1)).toContain("log.truncated");
      expect(lines.filter((l) => l.includes("log.truncated"))).toHaveLength(1);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("reports an unwritable file once and does not throw", async () => {
    const said: string[] = [];
    const w = createRunWriter(path.join("Z:", "no", "such", "\0drive", "run.ndjson"), (l) => void said.push(l));
    w.write("a");
    w.write("b");
    await w.flush();
    expect(said).toHaveLength(1);
  });
});
