import { describe, expect, it } from "vite-plus/test";
import type { Voice } from "@speakkit/protocol";
import type { DocMeta } from "../../../shared/library/contract";
import type { MeetingRow } from "../../../shared/meetings/contract";
import { buildCommands, DEFAULT_RECENT, type Command, filterCommands, paletteView, rememberCommand } from "./model";

const voices: Voice[] = [
  { id: "af_bella", name: "Bella", lang: "en-US", gender: "female", quality: "A", traits: "warm" },
  { id: "bm_george", name: "George", lang: "en-GB", gender: "male", quality: "C" },
];
const doc = (id: string, title: string, wordCount: number) => ({ id, title, wordCount, origin: "example.com" }) as DocMeta;
const docs = [doc("d1", "Meeting notes 12 Nov", 320), doc("d2", "Chapter 4 draft", 40)];
const all = buildCommands(voices, docs);
const titles = (q: string) => filterCommands(all, q).map((c) => c.title);

describe("commands", () => {
  it("has no New reading command", () => {
    expect(all.some((c) => /new reading/i.test(c.title))).toBe(false);
  });
  it("opens the Dictation page with a microphone icon", () => {
    const c = all.find((x) => x.id === "page-dictation")!;
    expect([c.title, c.icon, c.action]).toEqual(["Open Dictation", "microphone", { type: "nav", page: "dictation" }]);
  });
  it("opens Dictation on the Models tab, and finds that command by model words", () => {
    const c = all.find((x) => x.id === "page-dictation-models")!;
    expect([c.title, c.does, c.action]).toEqual(["Open Dictation models", "Opens Dictation on the Models tab.", { type: "nav", page: "dictation", tab: "models" }]);
    expect(titles("model download")[0]).toBe("Open Dictation models");
    expect(titles("whisper")).toEqual(["Open Dictation models"]);
  });
  it("has no page command for Engines", () => {
    expect(all.some((c) => c.id === "page-engines" || /engines/i.test(c.title))).toBe(false);
  });
  it("has a page command for every menu item and no Settings group", () => {
    expect(all.filter((c) => c.group === "Pages").map((c) => c.id)).toEqual([
      "page-home",
      "page-meetings",
      "page-library",
      "page-voices",
      "page-voice-chat",
      "page-dictation",
      "page-vocabulary",
      "page-history",
      "page-shortcuts",
      "page-browser",
      "page-privacy",
      "page-general",
      "page-dictation-models",
      "page-dictation-apps",
    ]);
    expect(all.some((c) => (c.group as string) === "Settings")).toBe(false);
  });
  it("builds readings with minutes and voices with a Voice hint", () => {
    expect(all.find((c) => c.id === "d-d1")).toMatchObject({ group: "Readings", hint: "2 min", action: { type: "open-doc", id: "d1" } });
    expect(all.find((c) => c.id === "d-d2")!.hint).toBe("1 min");
    expect(all.find((c) => c.id === "v-af_bella")).toMatchObject({ title: "Bella", hint: "Voice" });
  });
});

describe("filter", () => {
  it("matches nothing for an empty or blank query", () => {
    expect(titles("")).toEqual([]);
    expect(titles("   ")).toEqual([]);
  });
  it("finds a voice by name and by id, case-insensitively", () => {
    expect(titles("BELLA")).toEqual(["Bella"]);
    expect(titles("bm_geo")).toEqual(["George"]);
  });
  it("finds readings by title and origin", () => {
    expect(titles("chapter")).toEqual(["Chapter 4 draft"]);
    expect(titles("example.com")).toEqual(["Meeting notes 12 Nov", "Chapter 4 draft"]);
  });
  it("matches keywords and requires every word", () => {
    expect(titles("contrast")).toEqual(["Open Shortcuts"]);
    expect(titles("keyboard accessibility")).toEqual(["Open Shortcuts"]);
    expect(titles("accessibility zzz")).toEqual([]);
  });
  it("ranks a title that starts with the word first", () => {
    expect(titles("dictation")[0]).toBe("Open Dictation");
  });
  it("finds a meeting by its title, with its day and time, and opens it", () => {
    const row = { id: "meeting-1", title: "Supplier call", startedAt: Date.now(), preview: { from: "notes", text: "new price" } } as MeetingRow;
    const list = buildCommands([], [], { meetings: [row] });
    const [hit] = filterCommands(list, "supplier");
    expect(hit).toMatchObject({ group: "Meetings", title: "Supplier call", icon: "users", action: { type: "open-meeting", id: "meeting-1" } });
    expect(hit!.hint).toMatch(/^Today, /);
    expect(hit!.does).toBe(hit!.hint);
    expect(filterCommands(list, "new price")).toEqual([]);
  });
  it("has one action, Record a meeting: nothing to pause, export, load, update, install, copy or open", () => {
    for (const q of ["pause", "mp3", "chrome", "clipboard", "engine", "updates", "token", "log folder"])
      expect(filterCommands(all, q).filter((c) => c.group !== "Pages")).toEqual([]);
    expect(all.filter((c) => c.group === "Actions").map((c) => [c.title, c.hint, c.action])).toEqual([["Record a meeting", "Opens the start dialog", { type: "record-meeting" }]]);
  });
  it("finds the App pages by their keywords", () => {
    expect(filterCommands(all, "global keys")[0]!.action).toEqual({ type: "nav", page: "shortcuts" });
    expect(filterCommands(all, "browser integration")[0]!.action).toEqual({ type: "nav", page: "browser" });
  });
  it("returns at most 30 results", () => {
    const many = buildCommands(
      [],
      Array.from({ length: 80 }, (_, i) => doc(`x${i}`, `Note ${i}`, 10)),
    );
    expect(filterCommands(many, "note")).toHaveLength(30);
  });
});

describe("view", () => {
  it("empty query shows Recent from the defaults and no voices", () => {
    const v = paletteView(all, "", []);
    expect(v.best).toBeNull();
    expect(v.sections.map((s) => s.label)).toEqual(["Recent"]);
    expect(v.sections[0]!.items.map((c) => c.title)).toEqual(["Open Dictation", "Open Library", "Open Voices"]);
    expect(v.flat.some((c) => c.group === "Voices" || c.group === "Readings")).toBe(false);
    expect(DEFAULT_RECENT).toHaveLength(3);
  });
  it("shows the commands that were run, newest first, and skips ids that no longer exist", () => {
    const v = paletteView(all, "", ["page-voices", "gone", "page-library"]);
    expect(v.sections[0]!.items.map((c) => c.id)).toEqual(["page-voices", "page-library"]);
  });
  it("falls back to the defaults when every remembered id is gone, such as the removed actions", () => {
    expect(paletteView(all, "", ["logs", "pause"]).sections[0]!.items.map((c) => c.id)).toEqual(DEFAULT_RECENT);
  });
  it("a query gives the best match first, then the rest grouped by kind", () => {
    const v = paletteView(all, "e", []);
    expect(v.best).toBe(v.flat[0]);
    expect(v.sections.every((s) => !s.items.includes(v.best!))).toBe(true);
    expect(v.flat).toHaveLength(filterCommands(all, "e").length);
    const labels = v.sections.map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it("a query with no match has no best card and no sections", () => {
    expect(paletteView(all, "dictatn zz", [])).toEqual({ best: null, sections: [], flat: [] });
  });
  it("walks the keys in the order drawn", () => {
    const v = paletteView(all, "o", []);
    expect(v.flat).toEqual([v.best, ...v.sections.flatMap((s) => s.items)]);
  });
});

describe("rememberCommand", () => {
  it("puts the newest first without repeats and keeps three", () => {
    expect(rememberCommand(["a", "b"], "b")).toEqual(["b", "a"]);
    expect(rememberCommand(["a", "b", "c"], "d")).toEqual(["d", "a", "b"]);
  });
});

describe("command table", () => {
  const row = (id: string) => {
    const { action, ...c } = all.find((x) => x.id === id)!;
    return [c.group, c.title, c.does, c.icon, c.keywords, action];
  };
  it("page and settings commands say what they open", () => {
    expect(row("page-library")).toEqual(["Pages", "Open Library", "Opens the Library page.", "book", expect.any(String), { type: "nav", page: "library" }]);
    expect(row("page-shortcuts")).toEqual(["Pages", "Open Shortcuts", "Opens the Shortcuts page.", "command", expect.any(String), { type: "nav", page: "shortcuts" }]);
  });
  it("a reading says it opens in the Library; its time rounds to the nearest minute, at least one", () => {
    const [a, b, c, d] = buildCommands([], [doc("a", "A", 0), doc("b", "B", 400), doc("c", "C", 399), doc("d", "D", 1600)]).filter((x) => x.group === "Readings");
    expect([a!.hint, b!.hint, c!.hint, d!.hint]).toEqual(["1 min", "3 min", "2 min", "10 min"]);
    expect([a!.does, a!.icon, a!.keywords]).toEqual(["Opens this reading in the Library.", "book", "example.com"]);
  });
  it("a voice says it plays a sample and carries region, gender and traits as keywords", () => {
    const [bella, george] = buildCommands(voices).filter((x) => x.group === "Voices");
    expect([bella!.does, bella!.icon, bella!.keywords]).toEqual(["Plays a short sample of this voice.", "microphone", "voice preview af_bella us female warm"]);
    expect(george!.keywords).toBe("voice preview bm_george uk male ");
  });
});

describe("ranking", () => {
  const cmd = (id: string, title: string, keywords?: string): Command => ({
    id,
    group: "Pages",
    title,
    does: "",
    icon: "bell",
    action: { type: "nav", page: "library" },
    ...(keywords ? { keywords } : {}),
  });
  const rank = (list: Command[], q: string) => filterCommands(list, q).map((c) => c.id);
  it("orders by start of title, start of a word, inside a word, then keyword only", () => {
    const list = [cmd("kw", "Zebra", "alpha"), cmd("mid", "Xalpha"), cmd("word", "Big alpha"), cmd("start", "Alpha one")];
    expect(rank(list, "alpha")).toEqual(["start", "word", "mid", "kw"]);
  });
  it("keeps the list order for equal scores and adds up the cost of every word", () => {
    const list = [cmd("b", "Beta"), cmd("a", "Beta two"), cmd("c", "Gamma beta")];
    expect(rank(list, "beta")).toEqual(["b", "a", "c"]);
    expect(rank([cmd("far", "Aaa xbbb"), cmd("near", "Aaa bbb")], "aaa bbb")).toEqual(["near", "far"]);
  });
  it("matches the group name as a keyword", () => {
    expect(filterCommands(all, "voices").some((c) => c.group === "Voices")).toBe(true);
    expect(rank([cmd("x", "Thing")], "pages")).toEqual(["x"]);
  });
  it("shows the commands run before in place of the defaults, and falls back to the defaults for an empty list", () => {
    expect(paletteView(all, "  ", ["page-voices"]).sections[0]).toMatchObject({ label: "Recent" });
    expect(paletteView(all, "", ["page-voices"]).sections[0]!.items.map((c) => c.id)).toEqual(["page-voices"]);
    expect(paletteView(all, "", []).sections[0]!.items.map((c) => c.id)).toEqual(DEFAULT_RECENT);
  });
});

describe("remaining literals", () => {
  it("a voice previews that voice and a query with tabs or repeated spaces splits into words", () => {
    expect(all.find((c) => c.id === "v-af_bella")!.action).toEqual({ type: "preview", voice: "af_bella" });
    expect(titles("keyboard 	  accessibility")).toEqual(["Open Shortcuts"]);
  });
  it("each section holds only commands of its own group, in list order", () => {
    const v = paletteView(all, "o", []);
    for (const sec of v.sections) expect(sec.items.every((c) => c.group === sec.label)).toBe(true);
    expect(v.sections.length).toBeGreaterThan(1);
  });
  it("commands built without readings or voices have none", () => {
    expect(buildCommands().filter((c) => c.group === "Readings" || c.group === "Voices")).toEqual([]);
  });
  it("a command without keywords still matches its title and group, and equal scores keep list order", () => {
    const a = { id: "a", group: "Pages", title: "Same", does: "", icon: "bell", action: { type: "nav", page: "library" } } as Command;
    const b = { ...a, id: "b" } as Command;
    expect(filterCommands([b, a], "same").map((c) => c.id)).toEqual(["b", "a"]);
    expect(filterCommands([a], "pages")).toEqual([a]);
    expect(filterCommands([a], "undefined")).toEqual([]);
    expect(filterCommands([a], "stryker")).toEqual([]);
  });
});
