import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { parseConfig } from "../shared/schemas";
import { appState } from "./app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown; document?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
  (globalThis as { document?: unknown }).document = { hidden: false };
  (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = class {};
});

import { loadLocale, LOCALES, setActiveLocale } from "../shared/i18n";
import { LocaleProvider } from "./i18n";
import { PAGE_REGISTRY } from "./page-registry";
import type { MenuPage } from "./routes";
import type { AppState } from "../shared/ipc";

const page = (sub: MenuPage, config = {}) => renderToStaticMarkup(<Settings s={appState({ config: parseConfig({ setupDone: true, ...config }) })} sub={sub} />);

afterEach(() => setActiveLocale("en")); // a page in another language switches the language of text built outside a screen

const Settings = ({ s, sub }: { s: AppState; sub: MenuPage }) => {
  const Page = PAGE_REGISTRY[sub];
  return <Page s={s} dispatch={() => {}} doc={null} />;
};
const PAGES_UNDER_TEST = ["general", "shortcuts", "privacy", "browser"] as const;

// The rarely opened pages load on first use: rendering each one starts its load, and the pass repeats until every page shows its title.
beforeAll(async () => {
  await Promise.all(LOCALES.map(loadLocale));
  for (const sub of PAGES_UNDER_TEST) page(sub);
  await vi.waitFor(
    () => {
      for (const sub of PAGES_UNDER_TEST) expect(page(sub)).toContain("<h1>");
      expect(page("general")).toContain("Update channel");
    },
    { timeout: 30_000, interval: 50 },
  );
});

describe("app pages", () => {
  it("builds every one with its own title, none a placeholder", () => {
    for (const sub of PAGES_UNDER_TEST) {
      expect(page(sub)).toContain("<h1>");
      expect(page(sub)).not.toContain("Coming soon");
    }
  });
});

describe("General in Spanish", () => {
  it("shows the page in the chosen language", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider choice="es">
        <Settings s={appState({ config: parseConfig({ setupDone: true, language: "es" }) })} sub="general" />
      </LocaleProvider>,
    );
    for (const text of ["Iniciar con Windows", "Idioma"]) expect(html).toContain(text);
    expect(html).not.toContain("Launch at login");
  });
});

describe("General", () => {
  it("shows the startup and language settings, and nothing about the tray or closing the window", () => {
    const html = page("general");
    for (const text of ["Start with Windows", "Language of Speak Kit", "Run setup again"]) expect(html).toContain(text);
    expect(renderToStaticMarkup(<Settings s={appState({ update: { kind: "idle", checkedAtMs: 1 } })} sub="general" />)).toContain("Up to date"); // the hero pill follows the update state
    for (const text of ["Start minimized", "Closing the window", "Tray icon", "Show in folder", "Import settings"]) expect(html).not.toContain(text);
    expect(html).not.toMatch(/clipboard/i); // Speak Kit never reads the clipboard
  });
});

describe("Storage", () => {
  it("offers to delete the downloaded models", () => {
    const html = page("privacy");
    expect(html).toContain("Free up space");
    expect(html).not.toContain("Open folder");
  });
});

describe("About", () => {
  it("tells a Mac user to delete the models before the Trash", () => {
    const html = renderToStaticMarkup(<Settings s={appState({ platform: "darwin" })} sub="general" />);
    expect(html).toContain("Before you drag Speak Kit to the Trash, use Privacy &gt; Free up space.");
  });

  it("says a Windows uninstall removes them", () => {
    expect(page("general")).toContain("Uninstalling Speak Kit removes the downloaded models.");
  });
});

const pageWith = (sub: MenuPage, over: Partial<Parameters<typeof appState>[0]> = {}) => renderToStaticMarkup(<Settings s={appState(over)} sub={sub} />);

describe("settings pages of the surface package", () => {
  it("General has its launch and language rows", () => {
    const html = pageWith("general");
    expect((html.match(/data-setting-row="general\/(launch|language)"/g) ?? []).length).toBe(2);
    expect(html).toContain("advanced-general");
    expect(html).not.toContain("Theme");
  });

  it("Accessibility lists the keyboard map and has no motion setting", () => {
    const html = pageWith("shortcuts");
    for (const t of ["Inside Speak Kit", ">Ctrl</kbd><kbd class=\"lm-kbd\">K</kbd>"]) expect(html).toContain(t);
    expect(html).not.toContain("screen reader");
    expect(html).not.toContain("Reduce motion");
  });

  it("Privacy lists every network host and has no telemetry statement", () => {
    const html = pageWith("privacy");
    expect(html).not.toContain("Telemetry");
    for (const h of ["github.com", "huggingface.co", "api.openai.com", "127.0.0.1"]) expect(html).toContain(h);
  });

  it("About keeps the update channel without a switch for checking, and its Advanced fold starts closed with the folders and the live log", () => {
    const html = pageWith("general");
    expect(html).toContain("Update channel");
    expect(html).not.toContain("Check automatically");
    expect(html).toMatch(/aria-expanded="false"[^>]*aria-controls="advanced-general"/);
    expect(html).toContain('id="advanced-general" hidden=""');
    for (const row of ["about/models-folder", "about/log-folder", "about/log"]) expect(html).toContain(`data-setting-row="${row}"`);
    for (const text of ["Models folder", "Open models folder", "Open log folder", "Log (last lines)"]) expect(html).toContain(text);
    expect(html).toContain("Speech engines, updates, folders and the log");
  });

  it("About shows the version, the channel, release notes and the network table", () => {
    const html = pageWith("general");
    for (const t of ["What&#x27;s new", "Update channel", "Stable", "Report a security issue", "Report a problem"]) expect(html).toContain(t);
    expect(pageWith("general", { config: parseConfig({ setupDone: true, updateChannel: "early" }) })).toContain("Early builds come first");
  });

  it("a settings notice shows above the page and names the repaired fields", () => {
    const html = pageWith("general", { settingsNotice: { kind: "repaired", fields: ["appearance"] } });
    expect(html).toContain("Some settings were reset");
    expect(html).toContain("appearance");
  });

  it("a newer settings file shows a warning", () => {
    const html = pageWith("general", { settingsNotice: { kind: "newer", version: 5 } });
    expect(html).toContain("newer version");
    expect(html).toContain("are not saved");
    expect(html).not.toContain("Dismiss");
  });

  it("a repaired-settings notice can still be dismissed", () => {
    expect(pageWith("general", { settingsNotice: { kind: "repaired", fields: ["speed"] } })).toContain("Dismiss");
  });
});

describe("What is new", () => {
  it("is a dialog opened from the About card, not a second page below it", () => {
    for (const sub of ["general"] as const) {
      const html = page(sub);
      expect(html.match(/data-testid="about-whats-new"/g)).toHaveLength(1);
      expect(html).not.toContain("No notes kept for this version");
    }
  });
});
