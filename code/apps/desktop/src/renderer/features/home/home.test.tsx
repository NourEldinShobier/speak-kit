import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { HistoryItem } from "../../../shared/dictation/contract";
import type { DocMeta } from "../../../shared/library/contract";

// The page shell reads the preload bridge when it loads.
vi.hoisted(() => void ((globalThis as { window?: unknown }).window = { speakkit: {} }));

import { ago, HomeView, type HomeViewProps } from "./HomeView";

const noop = () => {};
const NOW = 1_000_000_000;
const base: HomeViewProps = {
  fresh: undefined,
  noDocs: true,
  retention: "7d",
  onHistory: noop,
  doc: undefined,
  recent: [],
  speed: 1,
  hotkey: "Right Ctrl",
  connectBrowser: true,
  tryDictation: true,
  copied: null,
  now: NOW,
  onContinue: noop,
  onCopy: noop,
  onAdd: noop,
  onConnect: noop,
  onTry: noop,
};
const doc: DocMeta = {
  id: "a",
  title: "Small models",
  source: "paste",
  format: "text",
  origin: "",
  addedAt: 1,
  openedAt: 2,
  wordCount: 2000,
  progress: { sentence: 3, fraction: 0.6 },
  finished: false,
};
const item: HistoryItem = { id: "h", at: NOW - 600_000, text: "Move the review", raw: "", appName: "Outlook", durationMs: 1, expiresInMs: null };
const html = (p: Partial<HomeViewProps> = {}) => renderToStaticMarkup(<HomeView {...base} {...p} />);

describe("Home", () => {
  it("shows the empty state and the unfinished setup", () => {
    const h = html();
    expect(h).toContain("Nothing to listen to yet");
    expect(h).toContain("Connect your browser");
    expect(h).toContain("Hold Right Ctrl and talk.");
  });

  it("shows the reading to continue and recent dictations, with setup done", () => {
    const h = html({ doc, noDocs: false, recent: [item], connectBrowser: false, tryDictation: false });
    expect(h).toContain("Continue listening");
    expect(h).toContain("left</span>");
    expect(h).toContain("Outlook, 10 minutes ago");
    expect(h).toContain("Kept on this computer for 7 days");
    expect(h).toContain("See all in History");
    expect(h).not.toContain("Nothing to listen to yet");
    expect(h).not.toContain("Finish setting up");
  });

  it("offers a reading never opened", () => {
    const h = html({ fresh: { ...doc, addedAt: NOW }, noDocs: false });
    expect(h).toContain("New in your Library");
    expect(h).toContain("Pasted text, added today, ");
  });

  it("says how long ago in words", () => {
    expect(ago(NOW - 3_600_000, NOW, "en")).toBe("1 hour ago");
    expect(ago(NOW - 86_400_000, NOW, "en")).toBe("yesterday");
  });
});
