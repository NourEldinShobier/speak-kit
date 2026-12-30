import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const made = vi.hoisted(() => ({
  options: [] as Record<string, unknown>[],
  sent: [] as unknown[][],
  destroyed: 0,
  onLoaded: undefined as undefined | ((w: unknown) => void),
  shown: 0,
  wins: [] as { closed?: () => void; load: (w: unknown) => void; destroyed: boolean; gone?: (...a: unknown[]) => void }[],
}));
vi.mock("../renderer-page", () => ({ loadRenderer: vi.fn(async () => {}) }));
vi.mock("../secure-window", () => ({
  createSecureWindow: (options: Record<string, unknown>, onLoaded: (w: unknown) => void) => {
    made.options.push(options);
    made.onLoaded = onLoaded;
    const rec: (typeof made.wins)[number] = { load: onLoaded, destroyed: false };
    made.wins.push(rec);
    const w = {
      webContents: { send: (...a: unknown[]) => made.sent.push(a), on: (ev: string, fn: (...a: unknown[]) => void) => void (ev === "render-process-gone" && (rec.gone = fn)) },
      isDestroyed: () => rec.destroyed,
      on: (ev: string, fn: () => void) => void (ev === "closed" && (rec.closed = fn)),
      destroy: () => void (made.destroyed++, (rec.destroyed = true)),
      show: () => void made.shown++,
      showInactive: () => void made.shown++,
    };
    return w;
  },
}));

import { AudioWindow } from "./audio-window";

beforeEach(() => Object.assign(made, { options: [], sent: [], destroyed: 0, onLoaded: undefined, shown: 0, wins: [] }));

describe("AudioWindow", () => {
  it("is never shown, never in the taskbar, never focusable, and not throttled", () => {
    const w = new AudioWindow(() => ({}) as never);
    w.open();
    expect(made.options[0]).toMatchObject({ show: false, skipTaskbar: true, focusable: false, webPreferences: { backgroundThrottling: false } });
    expect(made.shown).toBe(0);
  });

  it("opens one window however often it is asked, and destroys it on close", () => {
    const w = new AudioWindow(() => ({}) as never);
    w.open();
    w.open();
    expect(made.options).toHaveLength(1);
    w.close();
    expect(made.destroyed).toBe(1);
    expect(w.window).toBeNull();
  });

  it("queues sentences until the page has loaded, then sends the state and the queue in order", () => {
    const w = new AudioWindow(() => ({ marker: 1 }) as never);
    w.open();
    w.sendUi({ type: "player", op: "pause" });
    w.sendState({ ignored: 1 } as never);
    expect(made.sent).toEqual([]);
    made.onLoaded!({ webContents: { send: (...a: unknown[]) => made.sent.push(a) } });
    expect(made.sent).toEqual([
      ["speakkit:state", { marker: 1 }],
      ["speakkit:ui", { type: "player", op: "pause" }],
    ]);
  });

  it("tells its owner when the page crashes or fails to load, and closes itself", () => {
    const lost = vi.fn();
    const w = new AudioWindow(() => ({}) as never, lost);
    w.open();
    made.wins[0]!.gone!({}, { reason: "crashed" });
    expect(lost).toHaveBeenCalledWith("the audio page stopped (crashed)");
    expect(made.destroyed).toBe(1);
    expect(w.window).toBeNull();
  });

  it("a closed event or a load of a destroyed page must not touch the page opened after it", () => {
    const w = new AudioWindow(() => ({ marker: 2 }) as never);
    w.open();
    w.close();
    w.open(); // a new reading starts right after the last one ended
    expect(made.wins).toHaveLength(2);
    made.wins[0]!.closed!(); // Electron reports the old page's close late
    expect(w.window).not.toBeNull();
    made.wins[0]!.load({ webContents: { send: (...a: unknown[]) => made.sent.push(a) } }); // and its load may still finish
    w.sendUi({ type: "player", op: "pause" });
    expect(made.sent).toEqual([]); // the new page has not loaded: its messages still wait
  });
});
