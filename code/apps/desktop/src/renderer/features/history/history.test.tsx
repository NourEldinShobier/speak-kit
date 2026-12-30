import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { HistoryItem } from "../../../shared/dictation/contract";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitDictation: {} };
});

import { groupByDay } from "../dictation";
import { HistoryRow } from "./HistoryRow";

const NOW = new Date(2026, 11, 19, 21, 41).getTime();
const at = (daysAgo: number, hour = 10) => new Date(2026, 11, 19 - daysAgo, hour, 0).getTime();
const item = (id: string, when: number, over: Partial<HistoryItem> = {}): HistoryItem => ({ id, at: when, text: `Text ${id}`, raw: `Text ${id}`, durationMs: 2000, expiresInMs: null, ...over });
const noop = () => undefined;
const row = (i: HistoryItem, extra: { onRetry?: () => void } = {}) => renderToStaticMarkup(<HistoryRow item={i} copied={false} onCopy={noop} onFix={noop} onDelete={noop} {...extra} />);

describe("History day groups", () => {
  it("puts same-day entries in one group, newest first, and starts a new group per day", () => {
    const groups = groupByDay([item("a", at(0, 12)), item("b", at(0, 9)), item("c", at(1)), item("d", at(3))], NOW);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(groups[0]!.label).toMatch(/today/i);
    expect(groups[1]!.label).toMatch(/yesterday/i);
  });

  it("returns no groups for no entries", () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});

describe("History row actions", () => {
  it("offers Retry only when a retry handler is given (a failed newest entry)", () => {
    const failed = item("f", at(0), { outcome: "failed" });
    expect(row(failed, { onRetry: noop })).toContain("Try again");
    expect(row(failed)).not.toContain("Try again");
  });

  it("always has Copy and a named menu, and no Paste again", () => {
    const html = row(item("x", at(0), { text: "Hello there" }));
    expect(html).toContain("Copy: Hello there");
    expect(html).toContain("More history actions");
    expect(html).not.toContain("Paste again");
  });

  it("names the online service only for the version it made", () => {
    const versions = ["v1", "v2"].map((id) => ({ id, model: "m", at: 1, text: id, ms: 0 }));
    const sent = (version: string) => row(item("o", at(0), { online: { service: "openai" }, versions, version }));
    expect(sent("v1")).toContain("OpenAI");
    expect(sent("v2")).not.toContain("OpenAI");
  });
});
