import { describe, expect, it } from "vite-plus/test";
import { takeDictationTab } from "./dictation-tab";
import { currentLoc, initShell, menuStartsFull, navigate, resolveNav, shellReducer, type ShellAction, type ShellState } from "./shell-model";

const run = (actions: ShellAction[], from: ShellState = initShell()) => actions.reduce(shellReducer, from);

describe("old and unknown places", () => {
  it("sends the old Engines page to Dictation, Models tab", () => {
    expect(resolveNav({ page: "engines" })).toEqual({ page: "dictation", tab: "models" });
    expect(resolveNav({ page: "engines", sub: "storage" })).toEqual({ page: "dictation", tab: "models" });
  });

  it("opens Dictation for a page this version does not have, and keeps a known place as it is", () => {
    expect(resolveNav({ page: "meetings" })).toEqual({ page: "library" });
    expect(resolveNav({ page: "settings", sub: "storage" })).toEqual({ page: "privacy" });
    expect(resolveNav({ page: "dictation", tab: "models" })).toEqual({ page: "dictation", tab: "models" });
  });

  it("goes to Dictation and leaves the Models tab for the page to take", () => {
    const seen: ShellAction[] = [];
    navigate((a) => seen.push(a), { page: "engines" });
    expect(seen).toEqual([{ type: "go", page: "dictation" }]);
    expect(takeDictationTab()).toBe("models");
    expect(takeDictationTab()).toBeNull();
  });
});

describe("navigation", () => {
  it("opens on Home", () => {
    expect(currentLoc(initShell()).page).toBe("home");
  });

  it("goes forward, back and forward again along the history", () => {
    let s = run([
      { type: "go", page: "voices" },
      { type: "go", page: "dictation" },
    ]);
    expect(s.hist.map((l) => l.page)).toEqual(["home", "voices", "dictation"]);
    s = run([{ type: "back" }, { type: "back" }, { type: "back" }], s);
    expect(currentLoc(s).page).toBe("home");
    s = run([{ type: "forward" }], s);
    expect(currentLoc(s).page).toBe("voices");
  });

  it("drops the forward entries when going somewhere new, and ignores a repeat of the current place", () => {
    let s = run([{ type: "go", page: "voices" }, { type: "go", page: "dictation" }, { type: "back" }, { type: "go", page: "history" }]);
    expect(s.hist.map((l) => l.page)).toEqual(["home", "voices", "history"]);
    s = run([{ type: "go", page: "history" }], s);
    expect(s.hist).toHaveLength(3);
  });

  it("closes the open reading when the page changes, keeps it on the same page", () => {
    const open = run([
      { type: "go", page: "library" },
      { type: "open-doc", doc: { id: "d1", autoplay: true } },
    ]);
    expect(run([{ type: "go", page: "library" }], open).doc).toEqual({ id: "d1", autoplay: true });
    expect(run([{ type: "go", page: "voices" }], open).doc).toBeNull();
    expect(run([{ type: "go", page: "voices" }, { type: "back" }], open).doc).toBeNull();
  });
});

describe("overlays", () => {
  it("toggles the sidebar and the palette", () => {
    expect(run([{ type: "toggle-side" }]).side).toBe(false);
    expect(run([{ type: "toggle-palette" }, { type: "toggle-palette" }]).palette).toBe(false);
    expect(run([{ type: "palette", open: true }]).palette).toBe(true);
  });

  it("closes the menu sheet on a page change and when the palette opens", () => {
    const open = run([{ type: "sheet", open: true }]);
    expect(open.sheet).toBe(true);
    expect(run([{ type: "go", page: "voices" }], open).sheet).toBe(false);
    expect(run([{ type: "toggle-palette" }], open).sheet).toBe(false);
  });

  it("starts with the full menu, or the rail when that (or an old hidden menu) was saved", () => {
    expect([null, "full", "rail", "hidden"].map(menuStartsFull)).toEqual([true, true, false, false]);
  });

  it("opens the quit and export dialogs", () => {
    expect(run([{ type: "quit", open: true }]).quit).toBe(true);
    expect(run([{ type: "export", open: { text: "x", jobId: "j1" } }]).exporting).toEqual({ text: "x", jobId: "j1" });
  });
});
