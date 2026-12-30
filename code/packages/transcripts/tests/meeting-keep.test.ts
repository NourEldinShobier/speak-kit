import { describe, expect, test, vi } from "vite-plus/test";
import { AUDIO_CAP_BYTES, createTranscripts, exportMarkdown, exportText, sweep, type Entry, type Transcripts, type TranscriptsDeps } from "../src";
import { clock, DIR, ids, MemFs, tone } from "./fakes";

const DAY = 86_400_000;
const T0 = 1_700_000_000_000;
const TRACKS = { you: "/spool/you.pcm", others: "/spool/others.pcm" };

const hear: TranscriptsDeps["transcribe"] = async (pcm) => ({ ok: true, speech: true, text: Math.max(...pcm.subarray(0, 4000)) > 5000 ? "the invoice is due on Friday" : "i will send the price" });
const broken: TranscriptsDeps["transcribe"] = async () => ({ ok: false, code: "engine-missing" });

function setup(over: Partial<TranscriptsDeps> = {}, fs = new MemFs()) {
  const time = clock(T0);
  const make = async (more: Partial<TranscriptsDeps> = {}) => {
    const t = await createTranscripts({
      dir: DIR,
      fs,
      now: time.now,
      newId: ids(),
      transcribe: hear,
      busy: () => false,
      sleep: time.sleep,
      model: () => "m",
      changed: () => {},
      meetingChunks: { targetSec: 2, maxSec: 3, searchSec: 1 },
      ...over,
      ...more,
    });
    await t.ready;
    return t;
  };
  return { fs, time, make };
}

const settled = (t: Transcripts, id: string, status: string) =>
  vi.waitFor(async () => {
    const d = await t.get(id);
    expect([d?.status, d?.queued]).toEqual([status, undefined]);
  });

async function meeting(t: Transcripts, fs: MemFs, { key = "m1", status = "done", ...over }: { key?: string; status?: string; typedNotes?: string; startedAt?: number; title?: string } = {}) {
  fs.files.set(TRACKS.you, new Uint8Array(tone(5, 2000).buffer));
  fs.files.set(TRACKS.others, new Uint8Array(tone(5, 9000).buffer));
  const r = await t.importMeeting({ key, title: "Supplier call", language: "auto", tracks: TRACKS, ...over });
  if (!r.ok) throw new Error(r.failure.message);
  await settled(t, r.id, status);
  return r.id;
}
const file = async (t: Transcripts, status: string) => {
  const r = await t.importAudio({ name: "talk.wav", pcm: tone(5), language: "auto" });
  if (!r.ok) throw new Error(r.failure.message);
  await settled(t, r.id, status);
  return r.id;
};
const audio = (fs: MemFs) => [...fs.files.keys()].filter((k) => k.startsWith(`${DIR}/audio/`) && k.endsWith(".pcm"));

describe("typed notes that cannot be read", () => {
  const NOTES = `${DIR}/items/meeting-m1.typed.json`;

  test("a second hand-over does not put the older notes of the recording over them", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs, { typedNotes: "first" });
    await t.setTypedNotes(id, "edited later");
    const read = fs.read.bind(fs);
    fs.read = async (file) => {
      if (file.replaceAll("\\", "/") === NOTES) throw new Error("EBUSY");
      return read(file);
    };
    fs.files.set(TRACKS.you, new Uint8Array(tone(5).buffer));
    await expect(t.importMeeting({ key: "m1", title: "x", language: "auto", tracks: TRACKS, typedNotes: "first" })).rejects.toThrow("EBUSY");
    // Nothing was deleted: the next start tries again.
    expect(fs.files.has(TRACKS.you)).toBe(true);
    await expect(t.typedNotes(id)).rejects.toThrow("EBUSY");
    // After a start that could not read them, the list shows them once they can be read.
    const again = await make();
    expect(again.meetings()).toMatchObject([{ id, hasTypedNotes: false }]);
    await expect(again.setTypedNotes(id, "over")).rejects.toThrow("EBUSY");
    fs.read = read;
    expect(await again.typedNotes(id)).toBe("edited later");
    await again.rename(id, "New title");
    expect(again.meetings()).toMatchObject([{ id, hasTypedNotes: true }]);
  });

  test("a damaged file is copied aside before something is saved over it, and goes with the meeting", async () => {
    const { fs, make } = setup();
    const id = await meeting(await make(), fs, { typedNotes: "first" });
    fs.files.set(NOTES, new TextEncoder().encode('{"text":"fir'));
    const t = await make();
    expect(await t.typedNotes(id)).toBe("");
    await t.setTypedNotes(id, "new");
    await t.setTypedNotes(id, "newer");
    expect(fs.text(NOTES.replace(".json", ".bad-1.json"))).toBe('{"text":"fir');
    expect(await t.typedNotes(id)).toBe("newer");
    await t.remove(id);
    expect([...fs.files.keys()].filter((f) => f.includes("meeting-m1"))).toEqual([]);
  });
});

test("a waiting meeting is deleted at once, while another one's text is made", async () => {
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const { fs, make } = setup({ transcribe: async (pcm, ...rest) => (await held, hear(pcm, ...rest)) });
  const t = await make();
  const add = async (key: string) => {
    fs.files.set(TRACKS.you, new Uint8Array(tone(5, 2000).buffer));
    fs.files.set(TRACKS.others, new Uint8Array(tone(5, 9000).buffer));
    const r = await t.importMeeting({ key, title: key, language: "auto", tracks: TRACKS });
    if (!r.ok) throw new Error(r.failure.message);
    return r.id;
  };
  const a = await add("a");
  const b = await add("b");
  await t.remove(b);
  expect(t.meetings()).toMatchObject([{ id: a, state: "making" }]);
  expect(audio(fs)).toHaveLength(2);
  go();
  await settled(t, a, "done");
});

describe("keeping meetings", () => {
  test("no age limit: a meeting stays where a file goes after 30 days", async () => {
    const { fs, time, make } = setup();
    const t = await make();
    const id = await meeting(t, fs);
    await file(t, "done");
    time.advance(400 * DAY);
    expect(await t.sweep()).toEqual({ removed: 1, audioDropped: 1 });
    expect(t.list().map((r) => r.id)).toEqual([id]);
    expect((await t.get(id))!.segments.length).toBeGreaterThan(0);
  });

  test("kept audio outlives every age", async () => {
    const { fs, time, make } = setup();
    const t = await make();
    const id = await meeting(t, fs);
    await t.keepAudio(id, true);
    time.advance(400 * DAY);
    await t.sweep();
    expect(audio(fs)).toHaveLength(2);
  });

  test("the size cap never touches meeting audio, and meeting audio does not push out a file's", () => {
    const entry = (id: string, over: Partial<Entry>): Entry => ({
      id,
      kind: "meeting",
      title: id,
      createdAt: T0,
      durationSec: 1,
      language: "auto",
      model: "m",
      status: "done",
      chunksDone: 1,
      chunksTotal: 1,
      audioBytes: AUDIO_CAP_BYTES,
      ...over,
    });
    const all = [entry("kept", { audio: "keep" }), entry("asked", { audio: "ask" }), entry("failed", { status: "failed" }), entry("file", { kind: "file", status: "failed", audioBytes: 10 })];
    expect(sweep(all, T0 + DAY)).toEqual({ remove: [], dropAudio: [] });
    const files = [entry("old", { kind: "file", status: "failed" }), entry("new", { kind: "file", status: "failed", createdAt: T0 + 1 })];
    expect(sweep([...all, ...files], T0 + DAY).dropAudio).toEqual(["file", "old"]);
  });

  test("audio without a finished text stays, whatever stopped it", () => {
    for (const status of ["failed", "interrupted", "cancelled", "queued", "transcribing"] as const) {
      const e: Entry = { id: "m", kind: "meeting", title: "m", createdAt: T0, durationSec: 1, language: "auto", model: "m", status, chunksDone: 0, chunksTotal: 1, audioBytes: 10 };
      expect(sweep([e], T0 + 400 * DAY), status).toEqual({ remove: [], dropAudio: [] });
    }
  });

  test("a failed meeting keeps its audio, also when asked to delete only the audio, and can be tried again much later", async () => {
    const { fs, time, make } = setup({ transcribe: broken });
    const first = await make();
    const id = await meeting(first, fs, { status: "failed", typedNotes: "ask about delivery" });
    time.advance(60 * DAY);
    await first.sweep();
    await first.dropAudio(id);
    expect(audio(fs)).toHaveLength(2);
    const t = await make({ transcribe: hear });
    expect((await t.resume(id)).ok).toBe(true);
    await settled(t, id, "done");
    // The question is new: its 7 days start now, not when the meeting was recorded.
    await t.sweep();
    expect(await t.get(id)).toMatchObject({ askAudio: true, typedNotes: "ask about delivery" });
    expect(audio(fs)).toHaveLength(2);
  });

  test("an unanswered question ends after 7 days: the audio goes, the text stays", async () => {
    const { fs, time, make } = setup();
    const t = await make();
    const id = await meeting(t, fs);
    time.advance(6 * DAY);
    await t.sweep();
    expect(audio(fs)).toHaveLength(2);
    time.advance(DAY + 1000);
    await t.sweep();
    expect(audio(fs)).toEqual([]);
    expect(await t.get(id)).toMatchObject({ status: "done", audioRemoved: true });
  });

  test("delete all covers imported files only", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs, { typedNotes: "mine" });
    await t.keepAudio(id, true);
    await file(t, "done");
    expect(await t.dropAllAudio()).toBe(0);
    expect(await t.removeAllFiles()).toBe(1);
    expect(t.list().map((r) => r.id)).toEqual([id]);
    expect(audio(fs)).toHaveLength(2);
    expect((await t.get(id))!.typedNotes).toBe("mine");
  });

  test("meeting audio is counted apart", async () => {
    const { fs, make } = setup();
    const t = await make();
    await meeting(t, fs);
    await file(t, "done");
    expect(t.storage()).toEqual({ audioBytes: 0, count: 1, meetings: { audioBytes: 2 * 160_000, count: 1 } });
  });

  test("a list from a newer version: nothing is deleted at start", async () => {
    const { fs, time, make } = setup();
    const id = await meeting(await make(), fs);
    const m = JSON.parse(fs.text(`${DIR}/manifest.json`)!) as { version: number };
    fs.files.set(`${DIR}/manifest.json`, new TextEncoder().encode(JSON.stringify({ ...m, version: 99 })));
    time.advance(400 * DAY);
    const t = await make();
    expect(audio(fs)).toHaveLength(2);
    expect(await t.setTypedNotes(id, "x")).toBe(false);
  });

  test("a meeting stored before these fields existed opens, with its start worked out", async () => {
    const { fs, time, make } = setup();
    const old = {
      id: "meeting-old",
      kind: "meeting",
      tracks: ["you", "others"],
      audio: "keep",
      title: "Old",
      createdAt: T0,
      durationSec: 60,
      language: "auto",
      model: "m",
      status: "done",
      chunksDone: 1,
      chunksTotal: 1,
      audioBytes: 4,
    };
    fs.files.set(`${DIR}/manifest.json`, new TextEncoder().encode(JSON.stringify({ version: 2, entries: [old] })));
    fs.files.set(`${DIR}/items/meeting-old.json`, new TextEncoder().encode(JSON.stringify({ segments: [{ start: 0, end: 1, text: "hello there", speaker: "you" }] })));
    fs.files.set(`${DIR}/audio/meeting-old.you.pcm`, new Uint8Array(4));
    time.advance(90 * DAY);
    const t = await make();
    expect(t.meetings()).toEqual([
      {
        id: "meeting-old",
        title: "Old",
        startedAt: T0 - 60_000,
        durationSec: 60,
        state: "ready",
        progress: 1,
        preview: { from: "words", text: "hello there" },
        hasTypedNotes: false,
        hasAudio: true,
        askAudio: false,
      },
    ]);
    expect(audio(fs)).toHaveLength(1);
  });
});

describe("typed notes", () => {
  test("survive an import killed after any step, and the next try", async () => {
    // the notes, copy, copy, the row, remove, remove
    for (let steps = 0; steps <= 6; steps++) {
      const { fs, make } = setup();
      for (const [f, loud] of [
        [TRACKS.you, 2000],
        [TRACKS.others, 9000],
      ] as const)
        fs.files.set(f, new Uint8Array(tone(5, loud).buffer));
      let left = steps;
      let dead = false;
      const dying = new Proxy(fs, {
        get(target, p) {
          const v = Reflect.get(target, p) as unknown;
          if (typeof v !== "function") return v;
          if (p !== "copy" && p !== "write" && p !== "remove") return v.bind(target);
          return (...a: unknown[]) => (left-- > 0 ? (v as (...x: unknown[]) => unknown).apply(target, a) : ((dead = true), new Promise(() => {})));
        },
      });
      const call = { key: "m1", title: "Call", language: "auto", tracks: TRACKS, typedNotes: "price is 40\nask again" };
      void (await make({ fs: dying, transcribe: () => new Promise(() => {}) })).importMeeting(call);
      for (let i = 0; i < 200 && !dead && (steps < 6 || fs.files.has(TRACKS.others)); i++) await new Promise((r) => setTimeout(r, 1));
      const t = await make();
      expect(await t.importMeeting(call), `after ${steps}`).toEqual({ ok: true, id: "meeting-m1" });
      expect((await t.get("meeting-m1"))!.typedNotes, `after ${steps}`).toBe("price is 40\nask again");
      expect(t.meetings()[0]!.preview, `after ${steps}`).toEqual({ from: "notes", text: "price is 40" });
    }
  });

  test("a repeated import never replaces notes edited in the library", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs, { typedNotes: "first" });
    await t.setTypedNotes(id, "");
    await meeting(t, fs, { typedNotes: "first" });
    expect((await t.get(id))!.typedNotes).toBeUndefined();
  });

  test("a failed import leaves no notes behind; a deleted meeting takes them along and a late save brings nothing back", async () => {
    const { fs, make } = setup();
    const t = await make();
    const typed = () => [...fs.files.keys()].filter((k) => k.endsWith(".typed.json"));
    fs.broken.add(`${DIR}/manifest.json`);
    await expect(meeting(t, fs, { typedNotes: "x" })).rejects.toThrow();
    expect(typed()).toEqual([]);
    expect(fs.files.has(TRACKS.you)).toBe(true);
    fs.broken.clear();
    const id = await meeting(t, fs, { typedNotes: "x" });
    expect(typed()).toHaveLength(1);
    await t.remove(id);
    expect(await t.setTypedNotes(id, "late")).toBe(false);
    expect(typed()).toEqual([]);
  });

  test("they are not the computer's notes, and a restart keeps them", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs);
    expect(await t.setTypedNotes(id, "edited later")).toBe(true);
    const d = await (await make()).get(id);
    expect(d).toMatchObject({ typedNotes: "edited later" });
    expect(d!.notes).toBeUndefined();
    expect(await t.setTypedNotes("nope", "x")).toBe(false);
  });

  test("exports put them under their heading, before the transcript", () => {
    const doc = { title: "Call", segments: [{ start: 65, end: 70, text: "hi", speaker: "others" as const }] };
    const names = { you: "You", others: "Print shop" };
    const notes = { text: "\n- price *40*\n\n# done\n", heading: "Your notes", transcriptHeading: "Transcript" };
    expect(exportText(doc, names, notes)).toBe("Call\n\nYour notes\n\n- price *40*\n\n# done\n\nTranscript\n\n[1:05] Print shop: hi\n");
    expect(exportMarkdown(doc, names, notes)).toBe("# Call\n\n## Your notes\n\n- price \\*40\\*  \n\n\\# done\n\n## Transcript\n\n**\\[1:05\\] Print shop:** hi\n");
    expect(exportText(doc, names, { ...notes, text: " \n " })).toBe("Call\n\n[1:05] Print shop: hi\n");
  });
});

describe("the list and the search", () => {
  test("the name for Others is saved for one meeting, trimmed and cut, and an empty one restores it", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs);
    await t.setOthersName(id, "  Print   shop ");
    expect((await (await make()).get(id))!.othersName).toBe("Print shop");
    await t.setOthersName(id, " ");
    expect(t.meetings()[0]).not.toHaveProperty("othersName");
  });

  test("states: making, waiting, failed; newest start first", async () => {
    const { fs, make } = setup({ transcribe: () => new Promise(() => {}) });
    const t = await make();
    for (const [key, startedAt] of [
      ["a", 2],
      ["b", 9],
    ] as const) {
      fs.files.set(TRACKS.you, new Uint8Array(tone(5, 2000).buffer));
      fs.files.set(TRACKS.others, new Uint8Array(tone(5, 9000).buffer));
      await t.importMeeting({ key, title: key, language: "auto", tracks: TRACKS, startedAt });
    }
    expect(t.meetings().map((m) => [m.id, m.state, m.progress])).toEqual([
      ["meeting-b", "waiting", 0],
      ["meeting-a", "making", 0],
    ]);
    const bad = setup({ transcribe: broken });
    const t2 = await bad.make();
    await meeting(t2, bad.fs, { status: "failed" });
    expect(t2.meetings()[0]).toMatchObject({ state: "failed", hasAudio: true });
  });

  test("finds parts of words in title, notes and transcript, says who and when, and leaves files out", async () => {
    const { fs, make } = setup();
    const t = await make();
    const id = await meeting(t, fs, { typedNotes: "greeting\nInvoice: ask Anna" });
    await file(t, "done");
    const [hit, ...rest] = t.searchMeetings("nvoic");
    expect(rest).toEqual([]);
    expect(hit).toMatchObject({ id, titleMarks: [] });
    expect(hit!.lines).toEqual([
      { source: "notes", index: 1, text: "Invoice: ask Anna", marks: [{ from: 1, to: 6 }] },
      { source: "others", at: 0, index: 0, text: "the invoice is due on Friday", marks: [{ from: 5, to: 10 }] },
    ]);
    expect(hit!.more).toBeGreaterThan(0);
    expect(t.searchMeetings("SUPPLIER")[0]).toMatchObject({ titleMarks: [{ from: 0, to: 8 }], lines: [], more: 0 });
    // one word in the title, the other in the text
    expect(t.searchMeetings("supplier price")).toHaveLength(1);
    expect(t.searchMeetings("supplier zebra")).toEqual([]);
    expect(t.searchMeetings(" ?")).toEqual([]);
  });

  test("a long line is cut around the match and the marks still fit", async () => {
    const { fs, make } = setup();
    const t = await make();
    await meeting(t, fs, { typedNotes: `${"a ".repeat(200)}İstanbul needle ${"b ".repeat(200)}` });
    const [line] = t.searchMeetings("needle")[0]!.lines;
    expect(line!.text.length).toBeLessThan(170);
    expect(line!.marks.map((m) => line!.text.slice(m.from, m.to))).toEqual(["needle"]);
  });
});
