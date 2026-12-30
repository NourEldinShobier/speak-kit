import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

/** The worker's side of a conversation: when the voice document may be closed. Chrome, the document and the page's port are fakes. */
type Listener = (m?: unknown) => void;
let doc = false;
let sent: { voice: { t: string }; sid: number }[] = [];
let voice: typeof import("./voice");

vi.mock("./player", () => ({ cancelPendingPlay: vi.fn(), runPlayerCommand: vi.fn() }));
vi.mock("./connection", () => ({ connect: vi.fn(async () => {}) }));
vi.mock("./state", () => ({ getState: async () => ({ status: "idle" }), publishState: vi.fn(), getQueue: async () => [], isSettled: () => true }));
vi.mock("../../features/settings", () => ({ getPort: async () => 1, getToken: async () => "tok" }));

function page(tabId = 7) {
  const on: { message?: Listener; disconnect?: Listener } = {};
  const got: unknown[] = [];
  voice.onVoicePort({
    name: "speakkit-voice",
    sender: { id: "ext", tab: { id: tabId } },
    postMessage: (m: unknown) => got.push(m),
    onMessage: { addListener: (f: Listener) => (on.message = f) },
    onDisconnect: { addListener: (f: Listener) => (on.disconnect = f) },
  } as never);
  return { got, talk: () => on.message!({ t: "start", page: { url: "https://a.example/", title: "T", text: "words" }, provider: "openai-live" }), leave: () => on.disconnect!() };
}
const says = (sid: number, msg: object) => voice.onVoiceFromOffscreen({ from: "offscreen", kind: "voice", tabId: 7, sid, msg } as never);
const wait = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms));
const ends = () => sent.filter((m) => m.voice.t === "end").length;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  doc = false;
  sent = [];
  vi.stubGlobal("chrome", {
    runtime: {
      id: "ext",
      getURL: (p: string) => p,
      getContexts: async () => (doc ? [{}] : []),
      sendMessage: async (m: (typeof sent)[number]) => void sent.push(m),
    },
    offscreen: { createDocument: async () => void (doc = true), closeDocument: async () => void (doc = false) },
    windows: { onRemoved: { addListener() {} } },
  });
  voice = await import("./voice");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a page that goes away", () => {
  it("keeps the document until it reports closed, and asks it only once", async () => {
    const p = page();
    p.talk();
    await wait(0);
    expect([doc, sent.at(-1)?.voice.t]).toEqual([true, "start"]);
    p.leave();
    says(1, { t: "view", view: { phase: "ended", muted: false } });
    await wait(400);
    expect([doc, ends()]).toEqual([true, 1]);
    says(1, { t: "closed" });
    await wait(0);
    expect(doc).toBe(false);
  });

  it("closes the document by itself when no word comes", async () => {
    const p = page();
    p.talk();
    await wait(0);
    p.leave();
    await wait(2100);
    expect(doc).toBe(false);
  });

  it("starts nothing when the page left before the document was ready", async () => {
    const p = page();
    p.talk();
    p.leave();
    await wait(0);
    expect([ends(), sent.some((m) => m.voice.t === "start")]).toEqual([1, false]);
    says(1, { t: "closed" }); // the document answers an end it knows nothing of
    await wait(0);
    expect(doc).toBe(false);
  });

  it("a new conversation in the same tab starts at once, and the old one's end does not touch it", async () => {
    const a = page();
    a.talk();
    await wait(0);
    a.leave();
    const b = page();
    says(1, { t: "view", view: { phase: "ended", muted: false } });
    expect(b.got).toEqual([]);
    b.talk();
    await wait(0);
    expect(sent.at(-1)).toMatchObject({ voice: { t: "start" }, sid: 2 });
    says(1, { t: "closed" });
    await wait(3000);
    expect(doc).toBe(true);
  });
});
