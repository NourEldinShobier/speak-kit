import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { parseConfig } from "../shared/schemas";
import { appState } from "./app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown; document?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
  (globalThis as { document?: unknown }).document = { hidden: false };
  (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = class {};
});

import { loadLocale, LOCALES } from "../shared/i18n";
import { LocaleProvider } from "./i18n";
import { PAGE_REGISTRY } from "./page-registry";
import type { MenuPage } from "./routes";
import type { AppState } from "../shared/ipc";
import { BrowserPage } from "./features/settings/BrowserPage";
import type { ReactNode } from "react";

const Settings = ({ s, sub }: { s: AppState; sub: MenuPage }) => {
  const Page = PAGE_REGISTRY[sub];
  return <Page s={s} dispatch={() => {}} doc={null} />;
};
const PAGES_UNDER_TEST = ["general", "shortcuts", "privacy", "browser"] as const;

// The rarely opened pages load on first use: rendering each one starts its load, and the pass repeats until every page shows its title.
beforeAll(async () => {
  await Promise.all(LOCALES.map(loadLocale));
  for (const sub of PAGES_UNDER_TEST) settings(sub);
  await vi.waitFor(
    () => {
      for (const sub of PAGES_UNDER_TEST) expect(settings(sub)).toContain("<h1>");
    },
    { timeout: 30_000, interval: 50 },
  );
});

const es = (node: ReactNode) => renderToStaticMarkup(<LocaleProvider choice="es">{node}</LocaleProvider>);
const settings = (sub: MenuPage, config = {}, over = {}) =>
  es(<Settings s={appState({ config: parseConfig({ setupDone: true, language: "es", ...config }), ...over })} sub={sub} />);

describe("language choice", () => {
  it("shows the Browser page in French and Arabic", () => {
    const browser = (choice: string) =>
      renderToStaticMarkup(
        <LocaleProvider choice={choice}>
          <BrowserPage s={appState()} />
        </LocaleProvider>,
      );
    expect(browser("fr")).toContain("Navigateur");
    expect(browser("ar")).toContain("المتصفح");
  });
});

describe("pages in Spanish", () => {
  it("Browser integration, with no pairing token (the extension pairs itself)", () => {
    const html = es(<BrowserPage s={appState()} />);
    for (const text of ["Navegador vinculado", "Instalar la extensión"]) expect(html).toContain(text);
    for (const text of ["Pairing token", "Token de vinculación", "Server port", "Regenerate"]) expect(html).not.toContain(text);
  });

  it("Shortcuts, with the names of the actions", () => {
    const html = settings("shortcuts");
    for (const text of ["Atajos", "Leer la selección", "Reproducir o pausar", "Cambiar el atajo de Reproducir o pausar", "Restablecer todos", "Vuelven a Ctrl+Alt+S y Space"])
      expect(html).toContain(text);
    expect(html).not.toContain("Read selection");
  });

  it("Shortcuts, with a clash", () => {
    const html = settings("shortcuts", {}, { shortcuts: { bindings: parseConfig({}).shortcuts, conflicts: { "play-pause": { reason: "taken", accelerator: "Ctrl+Alt+X", suggestion: null } } } });
    expect(html).toContain("Otra aplicación usa Ctrl+Alt+X.");
  });

  it("Privacy", () => {
    const html = settings("privacy");
    for (const text of ["Privacidad y almacenamiento", "Acceso al micrófono", "Comprobando...", "Abrir la configuración de Windows", "Dirección"]) expect(html).toContain(text);
    expect(html).not.toContain("Microphone access");
  });

  it("General", () => {
    const html = settings("general");
    for (const text of ["Abrir al iniciar sesión", "Idioma"]) expect(html).toContain(text);
    expect(html).not.toContain("Launch at login");
  });
});
