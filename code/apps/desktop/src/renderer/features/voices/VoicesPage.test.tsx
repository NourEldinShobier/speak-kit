import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { appState } from "../../app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: { voices: () => new Promise(() => {}) }, speakkitLibrary: {} };
});

import { PreviewCtx } from "../../pages";
import { VoicesPage } from "./VoicesPage";

const page = () =>
  renderToStaticMarkup(
    <PreviewCtx.Provider value={{ playing: null, error: null, toggle: async () => {} } as never}>
      <VoicesPage s={appState()} />
    </PreviewCtx.Provider>,
  );

describe("VoicesPage", () => {
  it("has the three tabs, search, accent and quality filters and the voice count", () => {
    const html = page();
    for (const text of [">Voices<", ">Pronunciations<", ">Voice chat<", 'aria-label="Search voices"', "All accents", "Any quality", "0 Kokoro voices"]) expect(html).toContain(text);
    expect(html).not.toContain('role="dialog"');
  });

  it("points to the Pronunciations tab", () => {
    const html = page();
    expect(html).toContain("Words said wrong?");
    expect(html).toContain("Fix a pronunciation");
  });
});
