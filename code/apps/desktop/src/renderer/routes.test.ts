import { describe, expect, it } from "vite-plus/test";
import { PAGES } from "../shared/ipc";
import { allItems, FOOT, MENU, menuItem, sidebarPage } from "./routes";

describe("routes", () => {
  it("the menu groups and rows are in the designed order", () => {
    expect(MENU.map((g) => [g.group, g.items.filter((i) => !i.under).map((i) => i.label)])).toEqual([
      ["", ["Home", "Meetings"]],
      ["Read", ["Library", "Voices"]],
      ["Dictation", ["Dictation", "Vocabulary", "History"]],
      ["App", ["Shortcuts", "Browser", "Privacy"]],
    ]);
    expect(FOOT.label).toBe("General");
  });
  it("Voice chat has no sidebar row; its parent stays highlighted", () => {
    expect(sidebarPage("voice-chat")).toBe("voices");
  });
  it("Engines and Settings are not pages, and Dictation answers to the model keywords", () => {
    expect(PAGES as readonly string[]).not.toContain("engines");
    expect(PAGES as readonly string[]).not.toContain("settings");
    expect(menuItem("dictation").keywords).toContain("speech model download");
  });
  it("every route id has a menu row, and nothing else", () => {
    expect(
      allItems()
        .map((i) => i.page)
        .sort(),
    ).toEqual([...PAGES].sort());
  });
});
