import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NotesDraft, notesDraft } from "./notes-draft";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** A store that answers with `ok`, and what it was asked to save. */
function store(stored = "", ok = true) {
  const s = {
    ok,
    saves: [] as string[],
    typedNotes: vi.fn(async () => stored),
    saveTypedNotes: vi.fn(async (_id: string, text: string) => {
      s.saves.push(text);
      return s.ok;
    }),
  };
  return s;
}

describe("NotesDraft", () => {
  it("saves once shortly after typing stops", async () => {
    const s = store();
    const d = new NotesDraft("1", s);
    await tick();
    expect(d.status).toBe("empty");
    d.type("a");
    await tick(300);
    d.type("ab");
    expect(d.status).toBe("saving");
    await tick(499);
    expect(s.saves).toEqual([]);
    await tick(1);
    expect(s.saves).toEqual(["ab"]);
    expect(d.status).toBe("saved");
    expect(d.settled).toBe(true);
  });

  it("saves in between while somebody keeps typing", async () => {
    const s = store();
    const d = new NotesDraft("1", s);
    await tick();
    for (let i = 1; i <= 20; i++) {
      d.type("x".repeat(i));
      await tick(200);
    }
    expect(s.saves.length).toBeGreaterThan(0);
    await tick(500);
    expect(s.saves.at(-1)).toBe("x".repeat(20));
  });

  it("asks main to save before flush returns, so Stop comes after it", async () => {
    const s = store();
    const d = new NotesDraft("1", s);
    await tick();
    d.type("last words");
    d.flush();
    expect(s.saves).toEqual(["last words"]);
    d.flush();
    expect(s.saves).toHaveLength(1);
  });

  it("keeps the text and tries again after a failure", async () => {
    const s = store("", false);
    const d = new NotesDraft("1", s);
    await tick();
    d.type("price 4%");
    await tick(500);
    expect(d.status).toBe("failed");
    expect(d.text).toBe("price 4%");
    s.ok = true;
    await tick(2000);
    expect(d.status).toBe("saved");
    expect(s.saves).toEqual(["price 4%", "price 4%"]);
  });

  it("puts stored notes before what was typed while they loaded", async () => {
    const s = store("old");
    const d = new NotesDraft("1", s);
    const loaded = vi.fn();
    d.onLoaded(loaded);
    d.type("new");
    d.flush();
    expect(s.saves).toEqual([]);
    await tick();
    expect(loaded).toHaveBeenCalledWith("old\n");
    expect(s.saves).toEqual(["old\nnew"]);
  });

  it("never saves over notes it could not read", async () => {
    const s = store("old");
    s.typedNotes.mockRejectedValueOnce(new Error("locked"));
    const d = new NotesDraft("1", s);
    d.type("new");
    await tick(1000);
    expect(s.saves).toEqual([]);
    expect(d.status).toBe("failed");
    await tick(2000);
    expect(s.saves).toEqual(["old\nnew"]);
    expect(d.status).toBe("saved");
  });

  it("an old failure does not hide a newer save", async () => {
    const s = store();
    const answers: ((ok: boolean) => void)[] = [];
    s.saveTypedNotes.mockImplementation(() => new Promise((r) => void answers.push(r)));
    const d = new NotesDraft("1", s);
    await tick();
    d.type("a");
    d.flush();
    d.type("ab");
    d.flush();
    answers[1]!(true);
    await tick();
    answers[0]!(false);
    await tick();
    expect(d.status).toBe("saved");
    expect(d.settled).toBe(true);
  });

  it("stops after the recording is deleted, and at some point after the page is left", async () => {
    const s = store("", false);
    const d = new NotesDraft("1", s);
    await tick();
    d.type("a");
    d.release();
    await tick(200_000);
    expect(s.saves.length).toBeLessThan(40);
    const other = new NotesDraft("2", s);
    await tick();
    other.type("b");
    other.drop();
    const n = s.saves.length;
    await tick(10_000);
    expect(s.saves).toHaveLength(n);
    expect(other.settled).toBe(true);
  });

  it("goes on trying when the page is opened again", async () => {
    const s = store("", false);
    const d = new NotesDraft("1", s);
    await tick();
    d.type("a");
    d.release();
    await tick(200_000);
    s.ok = true;
    d.hold();
    await tick(10);
    expect(d.status).toBe("saved");
  });

  it("is the same on the recording page and on the meeting page", async () => {
    const s = store("", false);
    vi.stubGlobal("window", { speakkitMeetings: s });
    const recording = notesDraft("7");
    await tick();
    recording.type("not saved yet");
    recording.release();
    expect(notesDraft("meeting-7")).toBe(recording);
    expect(notesDraft("meeting-7").text).toBe("not saved yet");
    recording.drop();
    vi.unstubAllGlobals();
  });
});
