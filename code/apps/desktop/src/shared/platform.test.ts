import { afterEach, describe, expect, it } from "vitest";
import { currentPlatform, isMac, platformOf, platformVars, setPlatform } from "./platform";
import { loadLocale, translate } from "./i18n";
import "./i18n/packs/main";
import "./i18n/packs/library";
import "./i18n/packs/shell";

describe("platform", () => {
  afterEach(() => setPlatform("win32"));
  it("treats anything but darwin as Windows", () => {
    expect([platformOf("darwin"), platformOf("linux"), platformOf(undefined)]).toEqual(["darwin", "win32", "win32"]);
    expect(isMac("darwin")).toBe(true);
  });
  it("labels keys per OS", () => {
    expect(platformVars("win32")).toEqual({ os: "Windows", ctrl: "Ctrl", alt: "Alt", cmd: "Ctrl" });
    expect(platformVars("darwin")).toEqual({ os: "macOS", ctrl: "Control", alt: "Option", cmd: "Cmd" });
    expect(platformVars("win32", "de").cmd).toBe("Strg");
  });
  it("fills pack placeholders for the current platform, Windows text unchanged", async () => {
    await Promise.all([loadLocale("de"), loadLocale("fr")]);
    setPlatform("win32");
    expect(translate("en", "err.shortcutReserved")).toBe("Windows uses that combination.");
    expect(translate("en", "err.shortcutModifier")).toBe("Use Ctrl or Alt together with another key.");
    expect(translate("de", "hud.copiedPaste")).toBe("Kopiert, mit Strg V einfügen");
    expect(translate("en", "lib.searchKey")).toBe("Ctrl F");
    setPlatform("darwin");
    expect(currentPlatform()).toBe("darwin");
    expect(translate("en", "err.shortcutReserved")).toBe("macOS uses that combination.");
    expect(translate("en", "err.shortcutModifier")).toBe("Use Control or Option together with another key.");
    expect(translate("fr", "hud.copiedPaste")).toBe("Copié, appuyez sur Cmd V pour coller");
    expect(translate("en", "lib.searchKey")).toBe("Cmd F");
  });
});

describe("microphone texts name the right OS", () => {
  afterEach(() => setPlatform("win32"));
  it("never says Windows on a Mac, in every language", async () => {
    const langs = ["en", "ar", "de", "es", "fr"] as const;
    await Promise.all(langs.map((l) => loadLocale(l)));
    setPlatform("win32");
    expect(translate("en", "err.micBlocked")).toBe("Windows blocks Speak Kit from using the microphone.");
    expect(translate("en", "sys.openWinSettings")).toBe("Open Windows settings");
    setPlatform("darwin");
    for (const l of langs) {
      for (const k of ["err.micBlocked", "sys.micBody", "sys.openWinSettings", "setup.micSilentBody"] as const) {
        const text = translate(l, k);
        expect(text, `${l} ${k}`).toContain("macOS");
        expect(text, `${l} ${k}`).not.toMatch(/windows|ويندوز/i);
      }
    }
  });
});
