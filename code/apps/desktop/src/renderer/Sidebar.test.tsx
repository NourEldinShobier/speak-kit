import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { Page } from "../shared/ipc";
import { appState } from "./app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { loadLocale, LOCALES } from "../shared/i18n";
import { LocaleProvider } from "./i18n";
import { Sidebar } from "./Sidebar";

beforeAll(() => Promise.all(LOCALES.map(loadLocale)));

const render = (page: Page) => renderToStaticMarkup(<Sidebar s={appState()} hidden={false} page={page} go={() => {}} onSearch={() => {}} onOpenExport={() => {}} />);

describe("sidebar in Spanish", () => {
  it("names the groups, pages and settings in the chosen language", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider choice="es">
        <Sidebar s={appState()} hidden={false} page="dictation" go={() => {}} onSearch={() => {}} onOpenExport={() => {}} />
      </LocaleProvider>,
    );
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    for (const w of ["Leer", "Biblioteca", "Voces", "Historial", "General"]) expect(text).toContain(`|${w}|`);
    expect(text).not.toContain("|Library|");
  });
});

describe("sidebar", () => {
  it("shows the header, groups and General in order, without Settings or Apps", () => {
    const html = render("dictation");
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    const order = ["Speak Kit", "Home", "Reading", "Library", "Voices", "Dictation", "Dictation", "Vocabulary", "History", "App", "Shortcuts", "Browser", "Privacy", "General"];
    let at = -1;
    for (const w of order) {
      const i = text.indexOf(`|${w}|`, at + 1);
      expect(i, w).toBeGreaterThan(at);
      at = i;
    }
    for (const w of ["Settings", "Apps", "Engines", "Recent", "New reading"]) expect(text).not.toContain(`|${w}|`);
  });
  it("has a search button in the header", () => {
    expect(render("home")).toContain('aria-label="Search');
  });
  it("marks only the open page", () => {
    for (const page of ["dictation", "privacy", "general"] as const) expect(render(page).match(/aria-current="page"/g)).toHaveLength(1);
  });
});
