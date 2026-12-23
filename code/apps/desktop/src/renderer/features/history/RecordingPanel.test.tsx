import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus, HistoryItem } from "../../../shared/dictation/contract";
import { DEFAULT_DICTATION } from "../../../shared/dictation/settings";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: { platform: "win32" }, speakkitDictation: {} };
});

import { RecordingPanel } from "./RecordingPanel";

const panel = (languageCode: string | undefined, languages = ["en", "ar"]) => {
  const s = { settings: { ...DEFAULT_DICTATION, model: "m", language: "en" }, models: [{ id: "m", name: "M", languages }] } as unknown as DictationStatus;
  const item = { id: "1", at: 0, text: "x", raw: "x", durationMs: 1000, expiresInMs: null, recording: true, ...(languageCode && { languageCode }) } as HistoryItem;
  return renderToStaticMarkup(<RecordingPanel item={item} s={s} kept="" openDictation={() => undefined} />);
};

describe("Transcribe again language", () => {
  it("starts from the entry's language", () => {
    expect(panel("ar")).toContain("Arabic");
  });

  it("starts from the main language when the entry has none or the model lacks it", () => {
    for (const html of [panel(undefined), panel("ar", ["en"])]) {
      expect(html).toContain("English");
      expect(html).not.toContain("Arabic");
    }
  });
});
