import { describe, expect, test } from "vite-plus/test";
import { createTranscripts, dropEcho, encodeWav16k, exportMarkdown, exportText, nodeFs, openPcm, planChunks, type Segment, type TranscriptsDeps } from "../src";
import { planSource } from "../src/chunker";
import { clock, DIR, MemFs, ids, tone } from "./fakes";

const enc = (s: string) => new TextEncoder().encode(s);
const YOU = "/spool/you.pcm";
const OTHERS = "/spool/others.pcm";
const SHORT = { targetSec: 2, maxSec: 3, searchSec: 1 };

/** The engine says which side it heard by how loud the piece is. */
const hear: TranscriptsDeps["transcribe"] = async (pcm) => ({ ok: true, speech: true, text: Math.max(...pcm.subarray(0, 4000)) > 5000 ? "they speak now" : "i answer here" });

async function setup(fs = new MemFs(), over: Partial<TranscriptsDeps> = {}) {
  const time = clock();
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
    meetingChunks: SHORT,
    ...over,
  });
  await t.ready;
  return { t, fs, time };
}

const record = (fs: MemFs) => {
  fs.files.set(YOU, new Uint8Array(tone(5, 2000).buffer));
  fs.files.set(OTHERS, new Uint8Array(tone(5, 9000).buffer));
};
const start = (t: Awaited<ReturnType<typeof setup>>["t"]) => t.importMeeting({ title: "Call", language: "auto", tracks: { you: YOU, others: OTHERS } });
const done = async (t: Awaited<ReturnType<typeof setup>>["t"], id: string, status = "done") => {
  for (let i = 0; i < 500; i++) {
    const d = await t.get(id);
    if (d?.status === status && d.queued === undefined) return d;
    await new Promise((r) => setTimeout(r, 1));
  }
  throw new Error(`never ${status}: ${JSON.stringify(await t.get(id))}`);
};

describe("meetings", () => {
  test("both tracks, merged by time, one speaker per line; audio waits for the answer; notes are refused", async () => {
    const fs = new MemFs();
    record(fs);
    let asked = 0;
    const { t, time } = await setup(fs, { notes: () => async () => (asked++, { ok: false, failure: { message: "no" } }) as never });
    const r = await start(t);
    if (!r.ok) throw new Error(r.failure.message);
    const d = await done(t, r.id);
    expect(d).toMatchObject({ kind: "meeting", askAudio: true, durationSec: 5 });
    expect(d.segments.map((s) => s.start)).toEqual([...d.segments.map((s) => s.start)].sort((a, b) => a - b));
    for (const s of d.segments) expect(s.text).toBe(s.speaker === "others" ? "they speak now" : "i answer here");
    expect((await t.writeNotes(r.id)).ok).toBe(false);
    expect(asked).toBe(0);
    await t.sweep();
    expect((await t.get(r.id))!.audioBytes).toBeGreaterThan(0);
    time.advance(8 * 86_400_000);
    await t.sweep();
    expect([...fs.files.keys()].filter((k) => k.endsWith(".pcm") && k.startsWith(DIR))).toEqual([]);
  });

  test("keep and delete cover both tracks", async () => {
    const fs = new MemFs();
    record(fs);
    const { t } = await setup(fs);
    const r = await start(t);
    if (!r.ok) throw new Error("import");
    await done(t, r.id);
    await t.keepAudio(r.id, true);
    await t.sweep();
    expect([...fs.files.keys()].filter((k) => k.endsWith(".pcm") && k.startsWith(DIR))).toHaveLength(2);
    await t.dropAudio(r.id);
    expect([...fs.files.keys()].filter((k) => k.endsWith(".pcm") && k.startsWith(DIR))).toEqual([]);
  });

  test("goes on by itself after a restart, keeping the pieces already saved", async () => {
    const fs = new MemFs();
    record(fs);
    let heard = 0;
    const first = await setup(fs, {
      transcribe: async (pcm, l, signal) => {
        if (++heard <= 2) return hear(pcm, l, signal);
        return new Promise((r) => signal.addEventListener("abort", () => r({ ok: false, code: "failed" })));
      },
    });
    const r = await start(first.t);
    if (!r.ok) throw new Error("import");
    while (heard < 3) await new Promise((res) => setTimeout(res, 1));
    await first.t.dispose();
    let again = 0;
    const second = await setup(fs, { transcribe: (pcm, l, s) => (again++, hear(pcm, l, s)) });
    const d = await done(second.t, r.id);
    expect(d.chunksDone).toBe(d.chunksTotal);
    expect(again).toBe(d.chunksTotal - 2);
  });

  test("a failed import leaves the recording where it was", async () => {
    const fs = new MemFs();
    record(fs);
    const { t } = await setup(fs);
    fs.fullAfter = 0;
    expect((await start(t)).ok).toBe(false);
    expect(fs.files.has(YOU) && fs.files.has(OTHERS)).toBe(true);
    expect([...fs.files.keys()].filter((k) => k.startsWith(`${DIR}/audio/`))).toEqual([]);
  });

  test("an import killed after any step is finished by the next try, once", async () => {
    // copy, copy, save the row, remove, remove
    for (let steps = 0; steps <= 5; steps++) {
      const fs = new MemFs();
      record(fs);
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
      const first = await setup(dying, { transcribe: () => new Promise(() => {}) });
      const call = { key: "m1", title: "Call", language: "auto", tracks: { you: YOU, others: OTHERS } };
      void first.t.importMeeting(call);
      for (let i = 0; i < 200 && !dead && (steps < 5 || fs.files.has(OTHERS)); i++) await new Promise((r) => setTimeout(r, 1));

      const { t } = await setup(fs);
      expect(await t.importMeeting(call), `after ${steps}`).toEqual({ ok: true, id: "meeting-m1" });
      await done(t, "meeting-m1");
      expect(t.list(), `after ${steps}`).toHaveLength(1);
      expect([...fs.files.keys()].sort().filter((k) => k.endsWith(".pcm"))).toEqual([`${DIR}/audio/meeting-m1.others.pcm`, `${DIR}/audio/meeting-m1.you.pcm`]);
    }
  });
});

const line = (speaker: "you" | "others", text: string, start = 0, end = 10): Segment => ({ start, end, text, speaker });

describe("echo", () => {
  const theirs = line("others", "Okay, yes, I think we should ship the release on Friday.");
  const kept = (s: Segment) => dropEcho([theirs, s]).length === 2;

  test("drops a repeated line", () => {
    expect(kept(line("you", "I think we should ship the release on Friday"))).toBe(false);
  });
  test("keeps short answers, own words, and the same words at another time", () => {
    for (const s of ["Yes.", "Okay.", "okay yes", "yes I think", "we should ship it on Monday instead", "Friday we should release, I think"]) expect(kept(line("you", s)), s).toBe(true);
    expect(kept(line("you", "I think we should ship the release on Friday", 20, 30))).toBe(true);
  });
});

test("export with speaker names; a file has none", () => {
  const doc = { title: "Call", segments: [line("you", "a *b*", 65), { start: 0, end: 1, text: "plain" }] };
  const names = { you: "You", others: "Others" };
  expect(exportText(doc, names)).toBe("Call\n\n[1:05] You: a *b*\n\n[0:00] plain\n");
  expect(exportMarkdown(doc, names)).toBe("# Call\n\n**\\[1:05\\] You:** a \\*b\\*\n\n**\\[0:00\\]** plain\n");
});

test("audio read in pieces from disk gives the plan of the audio in memory", async () => {
  const fs = new MemFs();
  const pcm = tone(100);
  pcm.fill(0, 25 * 16000, 26 * 16000);
  const wav = encodeWav16k(pcm);
  new DataView(wav.buffer).setUint32(40, 0, true); // a recording cut off before its header was finished
  fs.files.set("/a.wav", wav);
  const source = await openPcm(fs, "/a.wav");
  expect(source.length).toBe(pcm.length);
  expect(await planSource(source)).toEqual(planChunks(pcm));
  expect(await source.read(10, 14)).toEqual(pcm.slice(10, 14));
  expect(await nodeFs().size(`${DIR}/nothing`)).toBeUndefined();
});

describe("a store from version 1", () => {
  const entry = { id: "old", title: "Old talk", createdAt: 1_700_000_000_000, durationSec: 3, language: "auto", model: "m", status: "done", chunksDone: 1, chunksTotal: 1, audioBytes: 0 };
  const manifest = enc(JSON.stringify({ version: 1, entries: [entry] }));
  const words = enc(JSON.stringify({ segments: [{ start: 0, end: 3, text: "old words" }] }));
  const old = () => {
    const fs = new MemFs();
    fs.files.set(`${DIR}/manifest.json`, manifest);
    fs.files.set(`${DIR}/items/old.json`, words);
    return fs;
  };

  test("opens as files; the first write keeps a copy and never touches the words", async () => {
    const { t, fs } = await setup(old());
    expect(await t.get("old")).toMatchObject({ kind: "file", segments: [{ text: "old words" }] });
    await t.rename("old", "New name");
    expect(JSON.parse(fs.text(`${DIR}/manifest.json`)!)).toMatchObject({ version: 2, entries: [{ kind: "file", title: "New name" }] });
    expect(fs.files.get(`${DIR}/manifest.v1.json`)).toEqual(manifest);
    expect(fs.files.get(`${DIR}/items/old.json`)).toEqual(words);
  });

  test("a full disk leaves it as it was", async () => {
    const { t, fs } = await setup(old());
    fs.fullAfter = 0;
    await expect(t.rename("old", "New name")).rejects.toThrow();
    expect(fs.files.get(`${DIR}/manifest.json`)).toEqual(manifest);
    expect(fs.files.get(`${DIR}/items/old.json`)).toEqual(words);
  });
});

test("strikethrough, entities and a closing # show literally in Markdown", () => {
  expect(exportMarkdown({ title: "Notes #", segments: [{ start: 0, end: 1, text: "~~old~~ &copy;" }] }, { me: "You", them: "Them" } as never)).toBe(
    "# Notes \\#\n\n**\\[0:00\\]** \\~\\~old\\~\\~ \\&copy;\n",
  );
});
