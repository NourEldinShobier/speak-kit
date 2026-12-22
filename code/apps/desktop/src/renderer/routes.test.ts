import { describe, expect, it } from "vite-plus/test";
import { PAGES } from "../shared/ipc";
import { filterSettingsNav, MENU, menuItem, SETTINGS_NAV, settingsItem, sidebarPage } from "./routes";

describe("routes", () => {
  it("the menu groups and rows are in the designed order", () => {
    expect(MENU.map((g) => [g.group, g.items.map((i) => i.label)])).toEqual([
      ["Read", ["Library", "Voices", "Voice chat"]],
      ["Dictation", ["Dictation", "Apps", "Vocabulary", "History"]],
    ]);
  });
  it("Voice chat is a tab of Voices: no sidebar row of its own, and Voices stays highlighted", () => {
    expect(MENU.flatMap((g) => g.items).filter((i) => !i.under).map((i) => i.page)).not.toContain("voice-chat");
    expect(sidebarPage("voice-chat")).toBe("voices");
    expect(sidebarPage("library")).toBe("library");
  });
  it("Engines and Browser are not pages, and Dictation answers to the model keywords", () => {
    expect(PAGES as readonly string[]).not.toContain("engines");
    expect(PAGES as readonly string[]).not.toContain("browser");
    expect(menuItem("dictation").keywords).toContain("speech model download");
  });
  it("every route id has a menu row or a settings row, and nothing else", () => {
    expect(MENU.flatMap((g) => g.items.map((i) => i.page)).sort()).toEqual(PAGES.filter((p) => p !== "settings").sort());
    expect(SETTINGS_NAV.flatMap((g) => g.items.map((i) => i.id))).toEqual(["general", "shortcuts", "privacy", "browser", "about"]);
    expect(SETTINGS_NAV.map((g) => g.group)).toEqual([""]);
    expect(settingsItem("about").label).toBe("About");
  });
});

describe("filterSettingsNav", () => {
  const ids = (q: string) => filterSettingsNav(q).flatMap((g) => g.items.map((i) => i.id));
  it("returns every row for blank text", () => {
    expect(ids("  ")).toHaveLength(5);
  });
  it("matches label or keywords, every word, any case", () => {
    expect(ids("SHORTCUTS")).toEqual(["shortcuts"]);
    expect(ids("hotkey record")).toEqual(["shortcuts"]);
  });
  it("drops empty groups and returns nothing for no match", () => {
    expect(filterSettingsNav("shortcuts").map((g) => g.group)).toEqual([""]);
    expect(ids("zzzz")).toEqual([]);
  });
});

describe("settings icons", () => {
  it("use the shield glyph of the design for Privacy", () => {
    const icon = (id: string) => SETTINGS_NAV.flatMap((g) => g.items).find((i) => i.id === id)?.icon;
    expect(icon("privacy")).toBe("shield");
  });
});
