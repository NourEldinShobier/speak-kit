import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus, HudView } from "../../../shared/dictation/contract";
import { DEFAULT_DICTATION, type DictationConfig } from "../../../shared/dictation/settings";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: { platform: "win32" }, speakkitDictation: {} };
});

import { Pill } from "./HudPill";
import { SecondLanguageRow } from "./SecondLanguageRow";
import { allShortcuts } from "./shortcuts-model";

const status = (over: Partial<DictationConfig>, languages = ["en", "ar", "fr"]) =>
  ({ settings: { ...DEFAULT_DICTATION, model: "m", ...over }, models: [{ id: "m", languages }], readerShortcuts: {}, hotkeyReady: true }) as unknown as DictationStatus;
const row = (s: DictationStatus) => renderToStaticMarkup(<SecondLanguageRow s={s} />);

describe("second language row", () => {
  it("unset: placeholder, Not set, Add shortcut, the plain line", () => {
    const h = row(status({}));
    for (const words of ["Choose language", "Not set", "Add shortcut", "Give your other language its own key."]) expect(h).toContain(words);
    expect(h).not.toContain("Restore default");
  });

  it("only one of language and key asks for both", () => {
    expect(row(status({ secondLanguage: "ar" }))).toContain("Choose a language and a key.");
    expect(row(status({ secondLanguageHotkey: "ShiftRight" }))).toContain("Choose a language and a key.");
  });

  it("a language the model lacks is reported in red and stays chosen", () => {
    const h = row(status({ secondLanguage: "ar", secondLanguageHotkey: "ShiftRight" }, ["en"]));
    expect(h).toContain("The speech model does not understand Arabic. Choose another language.");
    expect(h).toContain("dp-second__problem");
    expect(h).toContain("Right Shift");
  });

  it("the second key is kept apart from the other shortcuts", () => {
    expect(allShortcuts(status({ secondLanguageHotkey: "ShiftRight" })).second).toBe("ShiftRight");
  });
});

describe("recording pill", () => {
  const view = (language?: string) => ({ kind: "recording", level: 0.5, since: 0, locked: false, hotkey: "Right Shift", ...(language ? { language } : {}) }) as unknown as HudView;

  it("names the language between the bars and the words, only for a second-language take", () => {
    const h = renderToStaticMarkup(<Pill view={view("ar")} />);
    expect(h).toContain('<span class="hud__lang">Arabic</span>');
    expect(h.indexOf("hud__bars")).toBeLessThan(h.indexOf("hud__lang"));
    expect(h.indexOf("hud__lang")).toBeLessThan(h.indexOf("Let go to finish"));
    expect(renderToStaticMarkup(<Pill view={view()} />)).not.toContain("hud__lang");
  });
});
