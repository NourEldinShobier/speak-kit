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
    expect(resolveNav({ page: "calendar" })).toEqual({ page: "library" });
    expect(resolveNav({ page: "meetings" })).toEqual({ page: "meetings" });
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

describe("the views of the Meetings page", () => {
  const meeting = (view?: string): ShellAction => ({ type: "go", page: "meetings", view });
  it("are places of their own, so Back returns to the list", () => {
    const s = run([meeting(), meeting("meeting-1"), meeting("meeting-1")]);
    expect(s.hist).toEqual([{ page: "home" }, { page: "meetings" }, { page: "meetings", view: "meeting-1" }]);
    expect(currentLoc(shellReducer(s, { type: "back" }))).toEqual({ page: "meetings" });
  });
  it("a recording that ended becomes its meeting, and a deleted meeting leaves no place behind", () => {
    const stopped = run([meeting(), meeting("recording"), { type: "swap-view", from: "recording", to: "meeting-1" }]);
    expect(currentLoc(stopped)).toEqual({ page: "meetings", view: "meeting-1" });
    const gone = shellReducer(stopped, { type: "swap-view", from: "meeting-1" });
    expect(gone.hist).toEqual([{ page: "home" }, { page: "meetings" }]);
    expect(gone.at).toBe(1);
  });
  it("keep the place when a view elsewhere in the history goes", () => {
    const s = run([meeting(), meeting("a"), meeting(), { type: "go", page: "home" }, { type: "swap-view", from: "a" }]);
    expect(s.hist.map((l) => l.page)).toEqual(["home", "meetings", "home"]);
    expect(currentLoc(s).page).toBe("home");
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

  it("keeps an open reading in history: the menu shows the list, Back closes the reader, returning does not replay", () => {
    const open = run([
      { type: "go", page: "library" },
      { type: "open-doc", doc: { id: "d1", autoplay: true } },
    ]);
    expect(currentLoc(open).doc).toEqual({ id: "d1", autoplay: true });
    expect(currentLoc(run([{ type: "go", page: "library" }], open)).doc).toBeUndefined();
    expect(currentLoc(run([{ type: "back" }], open))).toEqual({ page: "library" });
    expect(currentLoc(run([{ type: "go", page: "voices" }, { type: "back" }], open)).doc).toEqual({ id: "d1", autoplay: false });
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
