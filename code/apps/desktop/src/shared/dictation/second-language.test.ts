import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { DEFAULT_DICTATION, DictationConfigSchema } from "./settings";

describe("new dictation settings", () => {
  it("are off for a config saved before them", () => {
    expect(DEFAULT_DICTATION).toMatchObject({ pressEnter: false, secondLanguage: "", secondLanguageHotkey: "" });
  });

  it("drop a second key that clashes with the main one", () => {
    const c = v.parse(DictationConfigSchema, { hotkey: DEFAULT_DICTATION.hotkey, secondLanguageHotkey: DEFAULT_DICTATION.hotkey, secondLanguage: "ar" });
    expect(c).toMatchObject({ secondLanguageHotkey: "", secondLanguage: "ar", resetNotice: "clash" });
  });
});
