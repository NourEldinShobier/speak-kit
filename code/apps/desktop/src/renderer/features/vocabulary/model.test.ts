import { describe, expect, it } from "vite-plus/test";
import { importVocabulary, type Term } from "@speakkit/dictation";
import { checkDraft, cleanupRows, importView, savedTerms, suggestedTerms } from "./model";

const say = (k: string, p?: Record<string, string | number>) => (p ? `${k}:${Object.values(p).join(",")}` : k);
const t = (id: string, word: string, soundsLike: string[] = []): Term => ({ id, word, soundsLike });

describe("add word dialog", () => {
  const terms = [t("a", "Kubernetes")];

  it("stays disabled with nothing typed and enables for a new word", () => {
    expect(checkDraft(terms, { word: "  ", soundsLike: "" })).toEqual({ blocked: true });
    expect(checkDraft(terms, { word: "Grafana", soundsLike: "" })).toMatchObject({ blocked: false });
  });

  it("names the word that is already there and offers the entry", () => {
    const c = checkDraft(terms, { word: "kubernetes", soundsLike: "" });
    expect(c).toMatchObject({ blocked: true, message: '"Kubernetes" is already in the list.', existing: terms[0] });
  });

  it("does not call a word a duplicate of itself while editing it", () => {
    expect(checkDraft(terms, { word: "Kubernetes", soundsLike: "x" }, "a").blocked).toBe(false);
  });

  it("counts characters and says how far over it is", () => {
    const c = checkDraft(terms, { word: "x".repeat(214), soundsLike: "" });
    expect(c).toMatchObject({ blocked: true, counter: { length: 214, max: 200, over: true } });
    expect(c.message).toContain("214");
    expect(checkDraft(terms, { word: "x".repeat(200), soundsLike: "" }).blocked).toBe(false);
  });

  it("takes a program file name for the scope and refuses a name with spaces or a path", () => {
    expect(checkDraft(terms, { word: "Grafana", soundsLike: "", app: "code.exe" }).blocked).toBe(false);
    expect(checkDraft(terms, { word: "Grafana", soundsLike: "", app: " Code.EXE " }).blocked).toBe(false);
    expect(checkDraft(terms, { word: "Grafana", soundsLike: "", app: "Visual Studio Code" })).toMatchObject({ blocked: true, message: "Use the program file name, such as code.exe." });
    expect(checkDraft(terms, { word: "Grafana", soundsLike: "", app: "C:/Apps/code.exe" }).blocked).toBe(true);
  });

  it("allows the word of the list for one program, and ignores a suggestion with the same word", () => {
    expect(checkDraft(terms, { word: "Kubernetes", soundsLike: "", app: "code.exe" }).blocked).toBe(false);
    const withApp = [{ ...t("a", "Kubernetes"), app: "code" }];
    expect(checkDraft(withApp, { word: "kubernetes", soundsLike: "", app: "Code.exe" })).toMatchObject({ blocked: true, existing: withApp[0] });
    expect(checkDraft([{ ...t("s", "Kubernetes", ["kuber"]), suggested: true }], { word: "Kubernetes", soundsLike: "" }).blocked).toBe(false);
  });

  it("says the list is full at 500", () => {
    const full = Array.from({ length: 500 }, (_, i) => t(`i${i}`, `w${i}`));
    expect(checkDraft(full, { word: "new", soundsLike: "" })).toMatchObject({ blocked: true });
    expect(checkDraft(full, { word: "w1", soundsLike: "" }, "i1").blocked).toBe(false);
  });
});

describe("list", () => {
  const terms = [t("a", "Kubernetes", ["cooper netties"]), t("b", "Grafana", ["gruh fan ah"])];
  it("keeps suggestions out of the words", () => {
    const suggestion = { ...t("s", "Claude Code", ["cloud code"]), suggested: true, learned: { heard: "cloud code", count: 1, createdAt: 1 } };
    expect(savedTerms([...terms, suggestion]).map((x) => x.id)).toEqual(["a", "b"]);
    expect(suggestedTerms([...terms, suggestion]).map((x) => x.id)).toEqual(["s"]);
  });
});

describe("clean-up rows by language", () => {
  const byKey = (lang: string) => Object.fromEntries(cleanupRows(lang).map((r) => [r.key, r]));

  it("scopes fillers to English and lets it work there", () => {
    expect(byKey("en").fillers).toMatchObject({ scope: "English only" });
    expect(byKey("en").fillers?.unavailable).toBeUndefined();
    expect(byKey("auto").fillers?.unavailable).toBeUndefined();
  });

  it("marks fillers and formatting that German and Arabic do not have", () => {
    expect(byKey("de").fillers?.unavailable).toBe("Not available for German yet.");
    expect(byKey("ar").spokenFormatting?.unavailable).toBe("Not available for Arabic yet.");
    expect(byKey("de").spokenSymbols?.unavailable).toBeUndefined();
    expect(byKey("de").spokenFormatting?.unavailable).toBeUndefined();
  });

  it("lists the switches, with no scope on the language-free ones", () => {
    const rows = byKey("en");
    expect(Object.keys(rows)).toEqual(["fillers", "spokenSymbols", "spokenFormatting", "autoCapitalize", "stripFinalStop", "trailingSpace"]);
    expect(rows.autoCapitalize?.scope).toBeUndefined();
  });
});

describe("import result wording", () => {
  const base = { terms: [t("a", "Grafana")] };

  it("counts what was added and what was skipped, listing the lines", () => {
    const r = importVocabulary(base, `New\nGrafana\n${"y".repeat(201)}\n`, "txt");
    const v = importView(r, "words.txt", say);
    expect(v).toMatchObject({ title: "vp.impDone", failed: false });
    expect(v.body).toEqual(["vp.impAdded:1", "vp.impDup:1", "vp.impLong:1"]);
    expect(v.skipped).toEqual([
      { line: "Grafana", why: "vp.whyDuplicate" },
      { line: "y".repeat(201), why: "vp.whyLong" },
    ]);
  });

  it("merges into the existing words: keeps them, adds the new ones, drops duplicates ignoring case", () => {
    const r = importVocabulary(base, "Nginx\ngrafana\nKubernetes", "txt");
    expect(r.vocabulary.terms.map((x) => x.word).sort()).toEqual(["Grafana", "Kubernetes", "Nginx"]);
    
    expect(r.added).toBe(2);
    expect(r.duplicates).toBe(1);
  });

  it("adds nothing extra when nothing was skipped", () => {
    expect(importView(importVocabulary(base, "Other\nMore", "txt"), "f", say).body).toEqual(["vp.impAdded:2"]);
  });

  it("imports an old export with replacements as words heard as the replaced phrase", () => {
    const old = JSON.stringify({ version: 1, terms: [], replacements: [{ from: "cloud code", to: "Claude Code" }] });
    const r = importVocabulary(base, old, "json");
    expect(importView(r, "old.json", say).body).toEqual(["vp.impAdded:1"]);
    expect(r.vocabulary.terms.map((x) => [x.word, x.soundsLike])).toEqual([
      ["Grafana", []],
      ["Claude Code", ["cloud code"]],
    ]);
  });

  it("explains a file that cannot be read or comes from a newer version", () => {
    expect(importView(importVocabulary(base, "{", "json"), "bad.json", say)).toMatchObject({ failed: true, body: ["vp.impUnreadable:bad.json"] });
    expect(importView(importVocabulary(base, '{"version":9}', "json"), "n.json", say).body[0]).toBe("vp.impNewer:n.json");
  });
});
