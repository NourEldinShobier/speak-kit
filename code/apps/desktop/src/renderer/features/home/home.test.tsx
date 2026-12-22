import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { HistoryItem } from "../../../shared/dictation/contract";
import type { DocMeta } from "../../../shared/library/contract";

// The page shell reads the preload bridge when it loads.
vi.hoisted(() => void ((globalThis as { window?: unknown }).window = { speakkit: {} }));

import { ago, HomeView, type HomeViewProps } from "./HomeView";

const noop = () => {};
const NOW = 1_000_000_000;
const base: HomeViewProps = { doc: undefined, recent: [], speed: 1, hotkey: "Right Ctrl", connectBrowser: true, tryDictation: true, copied: null, now: NOW, onContinue: noop, onCopy: noop, onAdd: noop, onConnect: noop, onTry: noop };
const doc: DocMeta = { id: "a", title: "Small models", source: "paste", format: "text", origin: "", addedAt: 1, openedAt: 2, wordCount: 2000, progress: { sentence: 3, fraction: 0.6 }, finished: false };
const item: HistoryItem = { id: "h", at: NOW - 600_000, text: "Move the review", raw: "", appName: "Outlook", durationMs: 1, expiresInMs: null };
const html = (p: Partial<HomeViewProps> = {}) => renderToStaticMarkup(<HomeView {...base} {...p} />);

describe("Home", () => {
  it("shows the empty state and the unfinished setup", () => {
    const h = html();
    expect(h).toContain("Nothing here yet");
    expect(h).toContain("Connect your browser");
    expect(h).toContain("Hold Right Ctrl, say a sentence");
  });

  it("shows the reading to continue and recent dictations, with setup done", () => {
    const h = html({ doc, recent: [item], connectBrowser: false, tryDictation: false });
    expect(h).toContain("Continue listening");
    expect(h).toContain("60%");
    expect(h).toContain("Outlook, 10 minutes ago");
    expect(h).not.toContain("Nothing here yet");
    expect(h).not.toContain("Finish setting up");
  });

  it("says how long ago in words", () => {
    expect(ago(NOW - 3_600_000, NOW, "en")).toBe("1 hour ago");
    expect(ago(NOW - 86_400_000, NOW, "en")).toBe("yesterday");
  });
});
