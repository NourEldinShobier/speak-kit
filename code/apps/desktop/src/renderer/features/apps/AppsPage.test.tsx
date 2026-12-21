import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus } from "../../../shared/dictation/contract";

const status = (appTones: Record<string, string>, enabled = false) =>
  ({ rewriteKey: false, settings: { appTones, rewrite: { enabled }, rewriteWriter: "openai", rewriteDefault: "off", styles: [], modes: [] } }) as unknown as DictationStatus;
let current: DictationStatus | null = status({});
vi.mock("../dictation-bridge", () => ({ dictation: { historyList: () => Promise.resolve([]) }, patchDictation: () => Promise.resolve(), useDictation: () => current }));
vi.mock("../../ui", () => ({ Page: ({ title, lead, children }: { title: string; lead?: string; children: unknown }) => <section><h1>{title}</h1><p>{lead}</p>{children as never}</section> }));
vi.mock("../engines", () => ({ useSpeechModels: () => ({ view: null }), models: {} }));
const { AppsPage } = await import("./AppsPage");
const html = () => renderToStaticMarkup(<AppsPage />);

describe("AppsPage", () => {
  it("shows the empty state with both add buttons", () => {
    current = status({});
    const h = html();
    expect(h).toContain("No apps yet");
    expect(h).toContain("Add a site");
    expect(h).toContain("Add an app");
    expect(h).toContain("Polish my text");
  });
  it("lists each app with a tone group and its kind", () => {
    current = status({ slack: "casual", "example.com": "formal" });
    const h = html();
    expect(h).toContain("Tone per app");
    expect(h).toContain('data-app="slack"');
    expect(h).toContain("Tone for Slack");
    expect(h).toContain("Remove example.com");
    expect(h).toContain("Advanced");
  });
  it("asks for a writer when polish is on and none is ready", () => {
    current = status({}, true);
    expect(html()).toContain("Set up a writer in Advanced first.");
  });
  it("renders nothing but the header until the status arrives", () => {
    current = null;
    expect(html()).toContain("How your text is written in each app.");
  });
});
