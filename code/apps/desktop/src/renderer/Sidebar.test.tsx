import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { Page, SettingsSub } from "../shared/ipc";
import { appState } from "./app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { loadLocale, LOCALES } from "../shared/i18n";
import { LocaleProvider } from "./i18n";
import { Sidebar } from "./Sidebar";

beforeAll(() => Promise.all(LOCALES.map(loadLocale)));

const render = (page: Page, sub: SettingsSub = "general") =>
  renderToStaticMarkup(<Sidebar s={appState()} hidden={false} page={page} sub={sub} go={() => {}} onCloseSettings={() => {}} onOpenExport={() => {}} />);

describe("sidebar in Spanish", () => {
  it("names the groups, pages and settings in the chosen language", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider choice="es">
        <Sidebar s={appState()} hidden={false} page="dictation" sub="general" go={() => {}} onCloseSettings={() => {}} onOpenExport={() => {}} />
      </LocaleProvider>,
    );
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    for (const w of ["Menú", "Leer", "Biblioteca", "Chat de voz", "Historial", "Ajustes"]) expect(text).toContain(`|${w}|`);
    expect(text).not.toContain("|Library|");
  });
});

describe("sidebar", () => {
  it("shows the Menu title, groups and Settings in order, without New reading or Browser", () => {
    const html = render("dictation");
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    const order = ["Menu", "Reading", "Library", "Voices", "Voice chat", "Dictation", "Dictation", "Apps", "Vocabulary", "History", "Settings"];
    let at = -1;
    for (const w of order) {
      const i = text.indexOf(`|${w}|`, at + 1);
      expect(i, w).toBeGreaterThan(at);
      at = i;
    }
    expect(html).not.toContain("New reading");
    expect(html).not.toContain("Browser");
    expect(html).not.toContain("Engines");
    expect(html).not.toContain("Recent");
    expect(html).not.toContain("settings-footer");
  });
  it("has no Settings search field", () => {
    expect(render("settings")).not.toContain("Search settings");
  });
  it("marks only the open page", () => {
    expect(render("dictation").match(/aria-current="page"/g)).toHaveLength(1);
  });
  it("lists the 5 settings rows while in Settings, with one selected", () => {
    const html = render("settings", "privacy");
    expect(html.match(/href="#settings-/g)).toHaveLength(5);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("Close settings");
  });
});
