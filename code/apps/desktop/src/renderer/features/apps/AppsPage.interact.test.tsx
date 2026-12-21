import { parseHTML } from "linkedom";
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus } from "../../../shared/dictation/contract";

const patched = vi.hoisted(() => [] as { appTones?: Record<string, string> }[]);
const world = vi.hoisted(() => ({ tones: {} as Record<string, string>, history: [] as { app?: string; at: number }[] }));
vi.mock("../dictation-bridge", () => ({
  dictation: { historyList: () => Promise.resolve(world.history) },
  patchDictation: async (p: { appTones?: Record<string, string> }) => void patched.push(p),
  useDictation: () => ({ rewriteKey: false, historyCount: 0, settings: { appTones: world.tones, rewrite: { enabled: false }, rewriteWriter: "openai", rewriteDefault: "off", styles: [], modes: [] } }) as unknown as DictationStatus,
}));
vi.mock("../../ui", () => ({ api: {}, Page: ({ children }: { children: ReactNode }) => <section>{children}</section> }));
vi.mock("../engines", () => ({ useSpeechModels: () => ({ view: null }), models: {} }));
// The dialog and the select need a browser's layout: stand-ins with the same props.
vi.mock("@speakkit/ui", async (original) => ({
  ...(await original<typeof import("@speakkit/ui")>()),
  Select: ({ label }: { label: string }) => <span>{label}</span>,
  Toggle: ({ "aria-label": label }: { "aria-label": string }) => <span>{label}</span>,
  Modal: ({ open, title, children, footer }: { open: boolean; title: string; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
        {footer}
      </div>
    ) : null,
}));
const { AppsPage } = await import("./AppsPage");
const { createRoot } = await import("react-dom/client");

async function mount(tones: Record<string, string>, history: { app?: string; at: number }[] = [], hidden?: Record<string, number>) {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const store = new Map<string, string>(hidden ? [["speakkit.apps.hidden", JSON.stringify(hidden)]] : []);
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  Object.assign(globalThis, { window, document, localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  for (const k of Object.getOwnPropertyNames(window)) if (/^[A-Z]/.test(k) && !(k in globalThis)) (globalThis as Record<string, unknown>)[k] = (window as unknown as Record<string, unknown>)[k];
  patched.length = 0;
  Object.assign(world, { tones, history });
  await act(async () => createRoot(document.getElementById("root")!).render(<AppsPage />));
  return { document, store };
}
const rows = (d: Document) => [...d.querySelectorAll("li.apps-row")].map((li) => li.getAttribute("data-app"));
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => (el as HTMLElement).dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event("click", { bubbles: true })));
};
const button = (d: Document, text: string) => [...d.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

describe("AppsPage interactions", () => {
  it("adds a picked app with the default tone, then closes the dialog", async () => {
    const { document: d } = await mount({});
    await click(button(d, "Add an app"));
    expect(d.querySelector('[role="dialog"]')).toBeTruthy();
    await click(d.querySelector('[role="dialog"] button[class*="primary"]'));
    expect(patched).toEqual([{ appTones: { slack: expect.any(String) } }]);
    expect(d.querySelector('[role="dialog"]')).toBeNull();
  });
  it("keeps the dialog's add button off until a site is typed", async () => {
    const { document: d } = await mount({});
    await click(button(d, "Add a site"));
    expect((d.querySelector('[role="dialog"] button[class*="primary"]') as HTMLButtonElement).disabled).toBe(true);
    expect(patched).toEqual([]);
  });
  it("removes an app only after the confirmation, and remembers it as hidden", async () => {
    const { document: d, store } = await mount({ slack: "casual", "example.com": "formal" });
    await click(d.querySelector('[aria-label="Remove Slack"]'));
    expect(patched).toEqual([]);
    await click(button(d, "Keep it"));
    expect(patched).toEqual([]);
    await click(d.querySelector('[aria-label="Remove Slack"]'));
    await click(d.querySelector('[role="dialog"] button[class*="danger"]'));
    expect(patched).toEqual([{ appTones: { "example.com": "formal" } }]);
    expect(JSON.parse(store.get("speakkit.apps.hidden") ?? "{}")).toHaveProperty("slack");
  });
  it("shows a dictated-in app until it is removed, and brings it back after a newer dictation", async () => {
    const seen = [{ app: "notepad.exe", at: 1000 }];
    expect(rows((await mount({}, seen)).document)).toEqual(["notepad"]);
    expect(rows((await mount({}, seen, { notepad: 2000 })).document)).toEqual([]);
    expect(rows((await mount({}, [{ app: "notepad.exe", at: 3000 }], { notepad: 2000 })).document)).toEqual(["notepad"]);
  });
  it("treats a corrupt hidden list as nothing hidden", async () => {
    const { document: d } = await mount({}, [{ app: "notepad.exe", at: 1000 }], [] as unknown as Record<string, number>);
    expect(rows(d)).toEqual(["notepad"]);
  });
});
