import { parseHTML } from "linkedom";
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus, HistoryItem } from "../../../shared/dictation/contract";

const h = vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitDictation: {} };
  return { calls: [] as string[] };
});
vi.mock("../dictation-bridge", () => ({
  dictation: {
    historyRemove: async (id: string) => void h.calls.push(`remove:${id}`),
    historyCopy: async () => true,
    retry: async () => void h.calls.push("retry"),
    pasteLast: async () => undefined,
  },
  patchDictation: async () => undefined,
  useDictation: () => null,
}));
vi.mock("../../i18n", async (original) => {
  const m = await original<typeof import("../../i18n")>();
  return { ...m, useT: () => m.ENGLISH };
});
// The dialog needs a browser's layout: this stands in for it with the same props.
vi.mock("@speakkit/ui", async (original) => ({
  ...(await original<typeof import("@speakkit/ui")>()),
  Modal: ({ open, title, children, footer }: { open: boolean; title: string; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
        {footer}
      </div>
    ) : null,
}));
const { Groups } = await import("./HistoryPage");
const { createRoot } = await import("react-dom/client");

const item = (id: string, over: Partial<HistoryItem> = {}): HistoryItem => ({ id, at: Date.now(), text: `Text ${id}`, raw: `Text ${id}`, durationMs: 2000, expiresInMs: null, ...over });

async function mount(items: HistoryItem[], load = () => undefined) {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  for (const k of Object.getOwnPropertyNames(window)) if (/^[A-Z]/.test(k) && !(k in globalThis)) (globalThis as Record<string, unknown>)[k] = (window as unknown as Record<string, unknown>)[k];
  h.calls.length = 0;
  const s = { settings: {} } as unknown as DictationStatus;
  await act(async () => createRoot(document.getElementById("root")!).render(<Groups items={items} load={load} s={s} picked={null} toggle={() => undefined} openSettings={() => undefined} onFix={() => undefined} />));
  return document;
}
const button = (d: Document, text: string) => [...d.querySelectorAll("button")].find((b) => b.textContent === text || b.getAttribute("aria-label")?.startsWith(text)) as HTMLElement | undefined;
const press = (d: Document, text: string) => act(async () => button(d, text)!.click());

describe("History Groups", () => {
  it("asks before deleting: Cancel keeps the entry, Delete removes it and reloads", async () => {
    const load = vi.fn();
    const d = await mount([item("a")], load);
    await press(d, "Delete: Text a");
    expect(d.querySelector('[role="dialog"]')).not.toBeNull();
    await press(d, "Cancel");
    expect(h.calls).toEqual([]);
    await press(d, "Delete: Text a");
    await act(async () => ([...d.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === "Delete") as HTMLElement).click());
    expect(h.calls).toEqual(["remove:a"]);
    expect(load).toHaveBeenCalled();
  });

  it("offers Try again only on a failed newest entry, and it retries", async () => {
    const d = await mount([item("new", { outcome: "failed" }), item("old", { outcome: "failed", at: Date.now() - 1000 })]);
    expect([...d.querySelectorAll("button")].filter((b) => b.textContent === "Try again")).toHaveLength(1);
    await press(d, "Try again");
    expect(h.calls).toEqual(["retry"]);
  });
});
