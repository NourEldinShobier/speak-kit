import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Detail, Transcripts } from "@speakkit/transcripts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTranscriptFiles } from "./export-files";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "speakkit-export-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

const detail = (over: Partial<Detail> = {}) =>
  ({
    id: "1",
    kind: "file",
    status: "done",
    title: "Talk: *one*",
    segments: [
      { start: 0, end: 2, text: "first **bold** line" },
      { start: 3600, end: 3602, text: "last line" },
    ],
    ...over,
  }) as Detail;

function setup(d: Detail | undefined, pick: (name: string) => string | undefined = (name) => path.join(dir, name)) {
  const shown: string[] = [];
  const files = createTranscriptFiles(Promise.resolve({ get: async () => d } as unknown as Transcripts), { pickSave: async (name) => pick(name), reveal: (f) => void shown.push(f) });
  return { files, shown };
}

describe("saving an imported transcript", () => {
  it("writes the title and every line in order, with a file name Windows accepts", async () => {
    const { files, shown } = setup(detail());
    expect(await files.saveTranscript("1", "txt")).toMatchObject({ ok: true, name: "Talk   one.txt" });
    const text = await readFile(path.join(dir, "Talk   one.txt"), "utf8");
    expect(text.indexOf("Talk: *one*")).toBe(0);
    expect(text.indexOf("first **bold** line")).toBeLessThan(text.indexOf("last line"));
    files.showSaved();
    expect(shown).toEqual([path.join(dir, "Talk   one.txt")]);
  });

  it("shows Markdown characters literally in the .md", async () => {
    await setup(detail()).files.saveTranscript("1", "md");
    expect(await readFile(path.join(dir, "Talk   one.md"), "utf8")).toContain("first \\*\\*bold\\*\\* line");
  });

  it("writes nothing when the dialog is closed", async () => {
    expect(await setup(detail(), () => undefined).files.saveTranscript("1", "txt")).toEqual({ ok: false, canceled: true });
    expect(await readdir(dir)).toEqual([]);
  });

  it("says it failed when the file cannot be written", async () => {
    const { files } = setup(detail(), () => path.join(dir, "missing", "a.txt"));
    expect(await files.saveTranscript("1", "txt")).toEqual({ ok: false, canceled: false });
  });

  it.each([
    ["unfinished", detail({ status: "transcribing" })],
    ["failed", detail({ status: "failed" })],
    ["empty", detail({ segments: [] })],
    ["a meeting", detail({ kind: "meeting" })],
    ["gone", undefined],
  ])("refuses a transcript that is %s without asking where to save", async (_, d) => {
    let asked = false;
    const { files } = setup(d, () => ((asked = true), undefined));
    expect(await files.saveTranscript("1", "txt")).toEqual({ ok: false, canceled: false });
    expect(asked).toBe(false);
  });
});
