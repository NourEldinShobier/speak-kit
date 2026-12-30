import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { Detail } from "@speakkit/transcripts/pure";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {}, speakkitTranscripts: {} };
});

import { Head } from "./TranscriptParts";

const noop = () => {};
const detail = (over: Partial<Detail> = {}) =>
  ({ id: "t1", kind: "file", title: "Team sync", status: "done", audioBytes: 0, segments: [{ start: 0, end: 1, text: "Hello" }], ...over }) as unknown as Detail;
const head = (d: Detail) => renderToStaticMarkup(<Head detail={d} facts="Imported" onChanged={noop} onDelete={noop} onCopy={noop} onExport={noop} />);

describe("imported transcript header", () => {
  it("a finished one with text has Copy text, Export and Delete, also after the audio is gone", () => {
    const h = head(detail());
    expect(h).toContain("Copy text");
    expect(h).toContain("data-export");
    expect(h).toContain('aria-label="Delete"');
  });

  it.each([{ status: "transcribing" }, { status: "failed" }, { segments: [] }, { kind: "meeting" }] as unknown as Partial<Detail>[])("%o keeps only Delete", (over) => {
    const h = head(detail(over));
    expect(h).not.toContain("Copy text");
    expect(h).not.toContain("data-export");
    expect(h).toContain('aria-label="Delete"');
  });

  it("a title over 34 characters moves the actions under the facts", () => {
    expect(head(detail({ title: "A".repeat(35) }))).toContain("tr-head--under");
    expect(head(detail())).not.toContain("tr-head--under");
  });
});
