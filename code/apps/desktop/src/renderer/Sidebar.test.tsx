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

const render = (page: Page) => renderToStaticMarkup(<Sidebar s={appState()} rail={false} page={page} go={() => {}} onOpenExport={() => {}} />);

describe("sidebar in Spanish", () => {
  it("names the groups, pages and settings in the chosen language", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider choice="es">
        <Sidebar s={appState()} rail={false} page="dictation" go={() => {}} onOpenExport={() => {}} />
      </LocaleProvider>,
    );
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    for (const w of ["Leer", "Biblioteca", "Voces", "Historial", "General"]) expect(text).toContain(`|${w}|`);
    expect(text).not.toContain("|Library|");
  });
});

describe("sidebar", () => {
  it("shows the groups, status row and General in order, without app name, Settings or Apps", () => {
    const html = render("dictation");
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    const order = ["Home", "Meetings", "Reading", "Library", "Voices", "Dictation", "Dictation", "Vocabulary", "History", "App", "Shortcuts", "Browser", "Privacy", "Dictation off", "General"];
    let at = -1;
    for (const w of order) {
      const i = text.indexOf(`|${w}|`, at + 1);
      expect(i, w).toBeGreaterThan(at);
      at = i;
    }
    for (const w of ["Speak Kit", "Settings", "Apps", "Engines", "Recent", "New reading"]) expect(text).not.toContain(`|${w}|`);
  });
  it("has no search button, it is in the title bar", () => {
    expect(render("home")).not.toContain('aria-label="Search');
  });
  it("keeps every name for screen readers in the rail, without the native title tooltip", () => {
    const html = renderToStaticMarkup(<Sidebar s={appState()} rail page="home" go={() => {}} onOpenExport={() => {}} />);
    for (const w of ["Home", "Library", "Dictation off", "General"]) expect(html).toContain(`>${w}<`);
    expect(html).not.toContain("title=");
  });
  it("marks only the open page", () => {
    for (const page of ["dictation", "privacy", "general"] as const) expect(render(page).match(/aria-current="page"/g)).toHaveLength(1);
  });
});
