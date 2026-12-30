import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Ctx } from "../context";
import { parseConfig } from "../../shared/schemas";
import { IDLE_READER, type ReaderState } from "../../shared/reader";
import type { ToastCenter } from "../toasts";

const mocks = vi.hoisted(() => {
  const audio = {
    opened: [] as unknown[][],
    isOpen: false,
    closed: 0,
    ui: [] as { type: string; [k: string]: unknown }[],
    states: [] as unknown[],
    lost: undefined as undefined | ((why: string) => void),
  };
  return { audio, capture: vi.fn(async (): Promise<string> => ""), copyKeys: vi.fn(async () => {}) };
});
vi.mock("./audio-window", () => ({
  AudioWindow: class {
    constructor(_state: unknown, lost: (why: string) => void) {
      mocks.audio.lost = lost;
    }
    open() {
      if (mocks.audio.isOpen) return;
      mocks.audio.isOpen = true;
      mocks.audio.opened.push([]);
    }
    close() {
      mocks.audio.isOpen = false;
      mocks.audio.closed++;
    }
    sendUi(e: { type: string }) {
      mocks.audio.ui.push(e);
    }
    sendState(s: unknown) {
      mocks.audio.states.push(s);
    }
    owns = (c: unknown) => c === "audio-contents";
  },
}));
vi.mock("../system/selection", () => ({ captureSelection: mocks.capture }));
vi.mock("../system/keys", () => ({ sendCopyKeys: mocks.copyKeys }));
vi.mock("../system/clipboard", () => ({ electronClipboard: {} }));

import { createReading } from "./service";

const audio = { sampleRate: 24000, chunks: [new Int16Array(10)] };

function setup() {
  const states: ReaderState[] = [];
  const sinks = new Set<(s: unknown) => void>();
  const ctx = {
    state: { reader: IDLE_READER },
    config: { ...parseConfig({}), voice: "bf_emma", speed: 1.25 },
    sinks,
    publish: vi.fn(),
    showWindow: vi.fn(),
    log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    server: { speak: vi.fn(async () => audio) },
  } as unknown as Ctx;
  const notify = vi.fn();
  const reading = createReading(ctx, { notify } as unknown as ToastCenter, (s) => states.push(s));
  return { ctx, reading, notify, states, sinks };
}
const until = async (f: () => boolean) => {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(f()).toBe(true);
};

beforeEach(() => {
  Object.assign(mocks.audio, { opened: [], isOpen: false, closed: 0, ui: [], states: [] });
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("createReading", () => {
  it("reads text with the configured voice and speed and sends the audio to the hidden audio page", async () => {
    const t = setup();
    expect(t.reading.readText("Hello there.", "text")).toBe(true);
    await until(() => mocks.audio.ui.some((e) => e.type === "chunk"));
    expect(t.ctx.server.speak).toHaveBeenCalledWith({ text: "Hello there.", voice: "bf_emma", speed: 1.25 }, expect.any(AbortSignal));
    expect(mocks.audio.opened).toHaveLength(1);
    expect(t.ctx.state.reader).toMatchObject({ status: "preparing", source: "text", title: "Hello there.", total: 1 });
    expect(t.ctx.publish).toHaveBeenCalled();
    expect(t.states.at(-1)).toBe(t.ctx.state.reader);
  });

  it("text with nothing to say fails with a message instead of opening the player silently", () => {
    const t = setup();
    expect(t.reading.readText("   ", "text")).toBe(false);
    expect(t.ctx.state.reader).toMatchObject({ status: "error", error: { code: "nothing-to-read" } });
  });

  it("stop closes the audio page", async () => {
    const t = setup();
    t.reading.readText("One. Two.", "text");
    t.reading.command({ type: "stop" });
    expect(t.ctx.state.reader.status).toBe("idle");
    expect(mocks.audio.closed).toBeGreaterThan(0);
  });

  it("finishing shows nothing, and the audio page goes away six seconds later", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.reading.readText("Only one.", "text");
    await vi.waitFor(() => expect(mocks.audio.ui.some((e) => e.type === "chunk")).toBe(true));
    const { epoch } = mocks.audio.ui.find((e) => e.type === "chunk") as unknown as { epoch: number };
    t.reading.started(epoch, 0);
    t.reading.done(epoch, 0);
    expect(t.ctx.state.reader.status).toBe("finished");
    expect(t.notify).not.toHaveBeenCalled();
    const closedBefore = mocks.audio.closed;
    await vi.advanceTimersByTimeAsync(5999);
    expect(t.ctx.state.reader.status).toBe("finished");
    await vi.advanceTimersByTimeAsync(1);
    expect(t.ctx.state.reader.status).toBe("idle");
    expect(mocks.audio.closed).toBeGreaterThan(closedBefore);
  });

  it("readSelection reads what the capture found", async () => {
    const t = setup();
    mocks.capture.mockResolvedValueOnce("Selected words.");
    await t.reading.readSelection();
    expect(t.ctx.state.reader).toMatchObject({ source: "selection", title: "Selected words." });
  });

  it("readSelection says so when nothing is selected, and when capturing fails", async () => {
    const t = setup();
    mocks.capture.mockResolvedValueOnce("");
    await t.reading.readSelection();
    expect(t.ctx.state.reader.error).toEqual({ code: "no-selection" });
    mocks.capture.mockRejectedValueOnce(new Error("Reading the selection is only available on Windows."));
    await t.reading.readSelection();
    expect(t.ctx.state.reader.error).toEqual({ code: "unexpected", args: { detail: "Reading the selection is only available on Windows." } });
    expect(t.ctx.log.warn).toHaveBeenCalledWith("reading the selection failed", "Reading the selection is only available on Windows.");
  });

  it("ignores a second selection shortcut while the first is still capturing", async () => {
    const t = setup();
    let release!: (s: string) => void;
    mocks.capture.mockImplementationOnce(() => new Promise<string>((r) => (release = r)));
    const first = t.reading.readSelection();
    await t.reading.readSelection();
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    release("Done.");
    await first;
    expect(t.ctx.state.reader.title).toBe("Done.");
  });

  it("playback commands go to the controller and the audio page", () => {
    const t = setup();
    t.reading.readText("One. Two.", "text");
    t.reading.command({ type: "pause" });
    expect(t.ctx.state.reader.status).toBe("paused");
    expect(mocks.audio.ui).toContainEqual({ type: "player", op: "pause" });
    t.reading.command({ type: "resume" });
    expect(t.ctx.state.reader.status).not.toBe("paused");
    expect(mocks.audio.ui).toContainEqual({ type: "player", op: "resume" });
  });

  it("next and previous sentence seek through the controller", async () => {
    const t = setup();
    t.reading.readText("One. Two. Three.", "text");
    await until(() => mocks.audio.ui.some((e) => e.type === "chunk"));
    const { epoch } = mocks.audio.ui.find((e) => e.type === "chunk") as unknown as { epoch: number };
    t.reading.started(epoch, 0);
    mocks.audio.ui.length = 0;
    t.reading.command({ type: "step", by: 1 });
    await until(() => mocks.audio.ui.some((e) => e.type === "chunk" && e.index === 1));
    expect(mocks.audio.ui[0]).toEqual({ type: "player", op: "flush" });
    const next = mocks.audio.ui.find((e) => e.type === "chunk" && e.index === 1) as unknown as { epoch: number };
    t.reading.started(next.epoch, 1);
    mocks.audio.ui.length = 0;
    t.reading.command({ type: "step", by: -1 });
    await until(() => mocks.audio.ui.some((e) => e.type === "chunk" && e.index === 0));
    expect(mocks.audio.ui[0]).toEqual({ type: "player", op: "flush" });
  });

  it("a crashed audio page fails the reading with a notice instead of hanging", () => {
    const t = setup();
    t.reading.readText("One. Two.", "text");
    mocks.audio.lost!("the audio page stopped (crashed)");
    expect(t.ctx.state.reader).toMatchObject({ status: "error", error: { code: "unexpected", args: { detail: "the audio page stopped (crashed)" } } });
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.ctx.log.error).toHaveBeenCalled();
  });

  it("an error shows one plain notice, with no audio page; a second error shows another", () => {
    const t = setup();
    t.reading.controller.fail({ code: "no-selection" });
    expect(mocks.audio.opened).toHaveLength(0);
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify.mock.calls[0]![0]).toMatchObject({ event: "reading-error", title: "Could not read aloud" });
    t.reading.controller.fail({ code: "no-selection" });
    expect(t.notify).toHaveBeenCalledTimes(2);
    expect(t.notify.mock.calls[1]![0].taskKey).not.toBe(t.notify.mock.calls[0]![0].taskKey);
  });

  it("a second reading replaces the first: the old audio is flushed and the page stays open", async () => {
    const t = setup();
    t.reading.readText("First one.", "text");
    await until(() => mocks.audio.ui.some((e) => e.type === "chunk"));
    const closed = mocks.audio.closed;
    t.reading.readText("Second one.", "text");
    expect(mocks.audio.ui).toContainEqual({ type: "player", op: "flush" });
    expect(t.ctx.state.reader.title).toBe("Second one.");
    expect(mocks.audio.closed).toBe(closed);
  });

  it("dispose (quit during a reading) destroys the audio page and stops the linger timer", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.reading.readText("Only one.", "text");
    t.reading.controller.fail({ code: "no-selection" });
    const closed = mocks.audio.closed;
    t.reading.dispose();
    expect(mocks.audio.closed).toBeGreaterThan(closed);
    await vi.advanceTimersByTimeAsync(7000);
    expect(mocks.audio.closed).toBe(closed + 1);
  });

  it("forwards published state to the audio page and owns only its contents", () => {
    const t = setup();
    [...t.sinks][0]!({ marker: 1 });
    expect(mocks.audio.states).toEqual([{ marker: 1 }]);
    expect(t.reading.owns("audio-contents" as never)).toBe(true);
    expect(t.reading.owns("x" as never)).toBe(false);
  });
});
