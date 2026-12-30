import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createTranscripts, nodeFs, type Transcripts } from "@speakkit/transcripts";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { NotesDraft } from "../../renderer/features/meetings/notes-draft";
import { createMeetingCapture, MIN_START_BYTES, type CaptureHandlers } from "./capture";
import { createMeetingFiles } from "./files";
import { createMeetingService } from "./service";

let dir: string;
const open: Transcripts[] = [];
/** Runs left recording, as a killed app would be: the OS closes its files, here the test does. */
const services: ReturnType<typeof createMeetingService>[] = [];
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "sk-typed-"))));
afterEach(async () => {
  for (const s of services.splice(0)) await s.stopAndDelete();
  for (const t of open.splice(0)) await t.dispose();
  await rm(dir, { recursive: true, force: true, maxRetries: 4 });
});

/** These tests write real files and flush them; on a busy disk one second is not enough. */
const SOON = { timeout: 4_000 };

const loud = () => new Float32Array(1600).fill(0.5);

/** One run of the app on the same folder: the real capture, service and library, with a made-up microphone and engine. */
async function run(engine: "works" | "fails" = "works", fs = nodeFs()) {
  const s = { h: undefined as CaptureHandlers | undefined, ready: [] as { id: string; title: string; durationSec: number }[] };
  const spool = path.join(dir, "meetings");
  const capture = createMeetingCapture({
    dir: spool,
    ports: { pauseReading: () => {}, setDuckingBlocked: () => {} },
    source: () => ({ open: async (h) => ((s.h = h), { ok: true }), close: async () => {} }),
    freeBytes: async () => MIN_START_BYTES * 2,
    every: () => () => {},
  });
  let changed = () => {};
  const library = await createTranscripts({
    dir: path.join(dir, "transcripts"),
    fs,
    now: Date.now,
    newId: () => crypto.randomUUID(),
    transcribe: async () => (engine === "works" ? { ok: true, speech: true, text: "the price is forty" } : { ok: false, code: "engine-missing" }),
    busy: () => false,
    sleep: async () => {},
    model: () => "m",
    changed: () => changed(),
  });
  open.push(library);
  await library.ready;
  const service = createMeetingService({
    capture,
    library: Promise.resolve(library),
    language: () => "auto",
    onState: () => {},
    onSilent: () => {},
    onTranscriptReady: (t) => void s.ready.push(t),
    warn: () => {},
  });
  changed = service.libraryChanged;
  services.push(service);
  const record = async (title = "Supplier call") => {
    const st = await service.start({ title });
    if (st.state !== "recording") throw new Error(st.state);
    s.h!.block(0, loud(), loud());
    return st.meetingId;
  };
  return { s, spool, library, service, record, folder: () => readdir(spool) };
}

describe("typed notes of a recording", () => {
  it("are kept while it runs and reach the library at Stop; both ids go on working", async () => {
    const { service, record, library, folder, s } = await run();
    const id = await record();
    expect(await service.typedNotes(id)).toBe("");
    expect(await service.saveTypedNotes(id, "first")).toBe(true);
    expect(await service.typedNotes(id)).toBe("first");
    // The last keystrokes and Stop arrive together, and a save comes while the recording is on its way.
    const last = service.saveTypedNotes(id, "first\nlast");
    const stop = service.stop();
    const late = service.saveTypedNotes(id, "first\nlast words");
    expect(await Promise.all([last, late])).toEqual([true, true]);
    await stop;
    expect(await folder()).toEqual([]);
    expect((await library.get(`meeting-${id}`))!.typedNotes).toBe("first\nlast words");
    expect(await service.saveTypedNotes(id, "edited later")).toBe(true);
    expect(await service.typedNotes(`meeting-${id}`)).toBe("edited later");
    await expect.poll(() => s.ready, SOON).toEqual([{ id: `meeting-${id}`, title: "Supplier call", durationSec: 0.1 }]);
  });

  it("survive a crash: listed with the unfinished meeting, editable there, and recovered with it", async () => {
    const before = await run();
    const id = await before.record();
    await before.service.saveTypedNotes(id, "ask Anna");
    // No stop: the app is gone. The next start sees only the folder.
    const { service, library } = await run();
    await service.init();
    expect(await service.listUnfinished()).toMatchObject([{ id, state: "unfinished", typedNotes: "ask Anna" }]);
    expect(await service.saveTypedNotes(id, "ask Anna on Monday")).toBe(true);
    expect(await service.rename(id, "Print shop")).toBe(true);
    const r = await service.recover(id);
    expect(r).toEqual({ ok: true, id: `meeting-${id}` });
    expect(await library.get(`meeting-${id}`)).toMatchObject({ title: "Print shop", typedNotes: "ask Anna on Monday", startedAt: Number(id.split("-")[0]) });
  });

  it("survive a text that could not be made, and Try again", async () => {
    const first = await run("fails");
    const id = await first.record();
    await first.service.saveTypedNotes(id, "mine");
    await first.service.stop();
    await expect.poll(async () => (await first.library.get(`meeting-${id}`))?.status, SOON).toBe("failed");
    const { library, service } = await run();
    expect(await service.typedNotes(id)).toBe("mine");
    await library.resume(`meeting-${id}`);
    await expect.poll(async () => (await library.get(`meeting-${id}`))?.status, SOON).toBe("done");
    expect(await service.typedNotes(id)).toBe("mine");
  });

  it("are not thrown away when nothing was recorded", async () => {
    const { service } = await run();
    const st = await service.start({ title: "T" });
    if (st.state !== "recording") throw new Error(st.state);
    await service.saveTypedNotes(st.meetingId, "typed before the sound came");
    await service.stop();
    expect(await service.listUnfinished()).toMatchObject([{ typedNotes: "typed before the sound came", durationMs: 0 }]);
  });

  it("go with Stop and delete and with Discard; a late save brings nothing back", async () => {
    const { service, record, folder } = await run();
    const id = await record();
    await service.saveTypedNotes(id, "x");
    await service.stopAndDelete();
    expect(await service.saveTypedNotes(id, "late")).toBe(false);
    expect(await folder()).toEqual([]);
  });

  it("a hand-over cut off before the folder was deleted: one meeting, with its notes, and the folder goes", async () => {
    const first = await run();
    const id = await first.record();
    await first.service.saveTypedNotes(id, "mine");
    await first.service.stop();
    await expect.poll(async () => (await first.library.get(`meeting-${id}`))?.status, SOON).toBe("done");
    // What the app leaves when it ends after the sound went to the library: the list of the recording and its notes.
    const folder = path.join(first.spool, id);
    await mkdir(folder);
    await writeFile(path.join(folder, "meeting.json"), JSON.stringify({ v: 1, title: "Supplier call", startedAt: 1, state: "done" }));
    await writeFile(path.join(folder, "typed-notes.txt"), "mine, older");
    const { service, library, folder: left, s } = await run();
    expect(await service.listUnfinished()).toEqual([]);
    await service.init();
    expect(await left()).toEqual([]);
    expect(library.meetings()).toMatchObject([{ id: `meeting-${id}`, state: "ready" }]);
    expect(await service.typedNotes(id)).toBe("mine");
    expect(s.ready).toEqual([]);
  });

  it("a read that fails is not taken for no notes: what is typed then goes after the stored ones", async () => {
    const first = await run();
    const id = await first.record();
    await first.service.saveTypedNotes(id, "my notes");
    await first.service.stop();
    const fs = nodeFs();
    let locked = true;
    const { service, library } = await run("works", {
      ...fs,
      read: async (file) => {
        if (locked && file.endsWith(".typed.json")) throw Object.assign(new Error("busy"), { code: "EBUSY" });
        return fs.read(file);
      },
    });
    await expect(service.typedNotes(id)).rejects.toThrow("busy");
    // The meeting still opens and can be read.
    expect(await library.get(`meeting-${id}`)).toMatchObject({ title: "Supplier call" });
    const draft = new NotesDraft(id, service);
    draft.type("new");
    await expect.poll(() => draft.status, SOON).toBe("failed");
    locked = false;
    await expect.poll(() => draft.status, SOON).toBe("saved");
    expect(await service.typedNotes(id)).toBe("my notes\nnew");
  });

  it("a rename while recording shows at once and is the title in the library", async () => {
    const { service, record, library } = await run();
    const id = await record();
    expect(await service.rename(id, "  New   title ")).toBe(true);
    expect(service.state()).toMatchObject({ state: "recording", title: "New title" });
    expect(await service.rename(id, "  ")).toBe(false);
    await service.stop();
    expect((await library.get(`meeting-${id}`))!.title).toBe("New title");
  });

  it("an export holds the notes and the saved name for Others", async () => {
    const { service, record, library } = await run();
    const id = await record();
    await service.saveTypedNotes(id, "price: 40");
    await service.stop();
    const at = `meeting-${id}`;
    await expect.poll(async () => (await library.get(at))?.status, SOON).toBe("done");
    await library.setOthersName(at, "Print shop");
    const file = path.join(dir, "out.txt");
    await writeFile(file, "");
    const files = createMeetingFiles(Promise.resolve(library), { pickSave: async () => file, reveal: () => {} });
    expect(await files.saveTranscript(at, "txt", { you: "You", others: "Others" })).toMatchObject({ ok: true });
    const text = await readFile(file, "utf8");
    expect(text).toContain("Supplier call\n\nYour notes\n\nprice: 40\n\nTranscript\n\n");
    expect(text).toContain("Print shop: the price is forty");
  });
});
