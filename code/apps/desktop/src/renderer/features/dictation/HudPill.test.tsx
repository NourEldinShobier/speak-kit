import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { HudView } from "../../../shared/dictation/contract";

const bridge = vi.hoisted(() => {
  const speakkitDictation = { hudPointer: (_over: boolean): void => {}, hudAction: (_action: string): void => {} };
  (globalThis as { window?: unknown }).window = { speakkitDictation };
  return speakkitDictation;
});

import { clock, Pill } from "./HudPill";

const { createRoot } = await import("react-dom/client");
const css = () => readFileSync(new URL("./hud.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = (view: HudView) => renderToStaticMarkup(<Pill view={view} />);
const text = (view: HudView) =>
  html(view)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const take = (over: Partial<Extract<HudView, { kind: "recording" }>> = {}): HudView => ({ kind: "recording", locked: false, startedAt: 1000, level: 0.5, hotkey: "x", ...over });
const heights = (view: HudView) => [...html(view).matchAll(/block-size:(\d+)px/g)].map((m) => Number(m[1]));

describe("HUD pill", () => {
  it("says Dictation ready with the hotkey", () => {
    expect(text({ kind: "ready", hotkey: "Ctrl Alt Space" })).toBe("Dictation ready Ctrl Alt Space");
  });

  it("shows the level bars, the let-go hint and only the X while holding", () => {
    const h = html(take());
    expect(h).toContain("hud__lead--live");
    expect(h).toContain("Let go to finish");
    expect(h.match(/<button/g)).toHaveLength(1);
    expect(h).toContain('aria-label="Cancel"');
    expect(h).not.toContain("Done");
  });

  it("locked: Tap to finish and a Done button, no X", () => {
    const h = html(take({ locked: true, cancel: "Esc" }));
    expect(h).toContain("Tap x to finish");
    expect(h).toContain("hud__btn--primary");
    expect(h).not.toContain('aria-label="Cancel"');
  });

  it("keeps the bars between 4 and 24 px", () => {
    expect(Math.min(...heights(take({ level: 0 })))).toBe(4);
    expect(Math.max(...heights(take({ level: 1 })))).toBe(24);
  });

  it("shows Online in every state whose text goes online, and only the service while sending", () => {
    for (const view of [
      take(),
      take({ locked: true }),
      { kind: "transcribing" },
      { kind: "transcribing", loading: true },
      { kind: "transcribing", skip: { label: "Skip", id: "skip-rewrite" } },
    ] as HudView[])
      expect(html({ ...view, online: true })).toContain("Online");
    expect(text({ kind: "transcribing", online: true, sending: { service: "Groq", id: "cancel-send" } })).toBe("Sending to Groq");
  });

  it("draws a two-line error as a title over the next step", () => {
    const view: HudView = { kind: "error", text: "Could not insert the text", detail: "It is in History", icon: "alert-triangle", action: { label: "Try again", id: "paste-again" } };
    expect(html(view)).toContain('<span class="hud__title">Could not insert the text</span><span class="hud__caption">It is in History</span>');
    expect(html(view)).toContain("hud__lead--error");
    expect(html(view)).toContain("<button");
    expect(html({ kind: "error", text: "No microphone found", icon: "microphone-off" })).toContain("hud__title--wrap");
  });

  it("picks the leading circle of a notice and offers Undo", () => {
    expect(html({ kind: "notice", text: "Keyboard reconnected", detail: "Tap x to finish", icon: "microphone" })).toContain("hud__lead--live");
    expect(html({ kind: "notice", text: "Cancelled", icon: "cancelled", action: { label: "Undo", id: "undo-cancel" } })).toContain("Undo");
  });

  it("shows a spinner and no controls while transcribing, and Skip while tidying", () => {
    expect(html({ kind: "transcribing" })).toContain("lm-spin");
    expect(html({ kind: "transcribing" })).not.toContain("<button");
    expect(text({ kind: "transcribing", skip: { label: "Skip", id: "skip-rewrite", key: "Esc" } })).toBe("Tidying... Skip");
  });

  it("covers the short states", () => {
    expect(text({ kind: "transcribing" })).toBe("Transcribing…");
    expect(text({ kind: "transcribing", loading: true })).toBe("Loading speech model…");
    expect(text({ kind: "pasted" })).toBe("Pasted");
    for (const reason of ["clipboard", "secure-input", "elevated"] as const) expect(text({ kind: "copied", reason })).toBe("Press Ctrl V to paste Copied");
    expect(html({ kind: "pasted" })).toContain('data-kind="pasted"');
  });
});

describe("the recording instruction", () => {
  afterEach(() => void vi.useRealTimers());

  it("shows for 4 seconds, again for 4 seconds on lock, and stays readable after it fades", async () => {
    vi.useFakeTimers();
    const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
    Object.assign(window, { speakkitDictation: bridge });
    Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
    const root = createRoot(document.getElementById("root")!);
    const show = (view: HudView) => act(async () => root.render(<Pill view={view} />));
    const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
    const faded = () => document.querySelector(".hud__how")!.hasAttribute("data-off");
    const waveHidden = () => document.querySelector(".hud__live")!.hasAttribute("data-off");

    await show(take());
    await wait(3900);
    expect([faded(), waveHidden()]).toEqual([false, true]);
    await show(take({ level: 0.9 })); // a new level must not restart it
    await wait(100);
    expect([faded(), waveHidden()]).toEqual([true, false]);
    expect(document.querySelector(".hud__how")!.textContent).toBe("Let go to finish");

    await show(take({ locked: true }));
    expect(faded()).toBe(false);
    await show({ kind: "notice", text: "Keyboard reconnected", detail: "Tap x to finish" });
    await show(take({ locked: true }));
    await wait(4000);
    expect(faded()).toBe(true);
    await show({ kind: "notice", text: "Keyboard reconnected", detail: "Tap x to finish" });
    await show(take({ locked: true }));
    expect(faded()).toBe(true);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("timer", () => {
  it("counts minutes and seconds", () => {
    expect([0, 999, 1000, 4000, 59_999, 60_000, 83_000, -5].map(clock)).toEqual(["0:00", "0:00", "0:01", "0:04", "0:59", "1:00", "1:23", "0:00"]);
  });
});

describe("pill stylesheet", () => {
  it("does not restyle the page: the app window imports the pill, so only the HUD entry may set html, body and #root", () => {
    expect(css()).not.toMatch(/^(html|body|#root)\b/m);
    expect(readFileSync(new URL("./hud-main.tsx", import.meta.url), "utf8")).toContain('import "./hud-page.css"');
  });

  it("is a 48 high, fully round pill with round controls 8px in", () => {
    const pill = css().match(/\n\.hud \{[^}]*\}/)![0];
    expect(pill).toContain("--hud-h: 48px");
    expect(pill).toContain("--hud-inset: 8px");
    expect(pill).toContain("border: 1px solid var(--stroke-button, #d0d5dd)");
    expect(pill.replace(/\s+/g, " ")).toContain("box-shadow: 0 1px 2px rgb(0 0 0 / 0.1), 0 4px 12px rgb(0 0 0 / 0.16)");
    expect(css()).toContain(".hud:has(> .hud__btn:last-child)");
  });
});

describe("pill in the window", () => {
  async function mount() {
    const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
    const hudPointer = vi.fn();
    const hudAction = vi.fn();
    Object.assign(bridge, { hudPointer, hudAction });
    Object.assign(window, { speakkitDictation: bridge });
    Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
    const pointer = { on: false }; // linkedom has no hit test
    Object.assign(document, { elementFromPoint: () => (pointer.on ? document.querySelector(".hud__lead, .hud__text") : document.body) });
    Object.assign(document, { createRange: () => ({ selectNodeContents: () => {}, getClientRects: () => [] }) }); // nor line boxes
    const root = createRoot(document.getElementById("root")!);
    const show = (view: HudView) => act(async () => root.render(<Pill view={view} />));
    return { window, document, root, show, hudPointer, hudAction, pointer };
  }

  // React listens to pointerover/out and derives enter and leave from them.
  const fire = (window: { Event: typeof Event }, el: Element, type: string) =>
    act(async () => void el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { relatedTarget: null })));

  it("sends the notice's action when Undo is clicked", async () => {
    const { window, document, root, show, hudAction } = await mount();
    await show({ kind: "notice", text: "Cancelled", icon: "cancelled", action: { label: "Undo", id: "undo-cancel" } });
    await fire(window, document.querySelector("button")!, "click");
    expect(hudAction.mock.calls).toEqual([["undo-cancel"]]);
    await act(async () => root.unmount());
  });

  it("reports the pointer from the pill itself in every view, and a click on a recording's body does nothing", async () => {
    const { window, document, root, show, hudPointer, hudAction } = await mount();
    for (const view of [take(), { kind: "transcribing" }, { kind: "pasted" }, { kind: "notice", text: "n" }] as HudView[]) {
      await show(view);
      hudPointer.mockClear();
      await fire(window, document.querySelector(".hud")!, "pointerover");
      await fire(window, document.querySelector(".hud")!, "pointerout");
      expect(hudPointer.mock.calls).toEqual([[true], [false]]);
    }
    await show(take());
    await fire(window, document.querySelector(".hud")!, "click");
    expect(hudAction).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it("says again where the pointer is once a new view has settled, so no capture stays stuck", async () => {
    vi.useFakeTimers();
    const { window, document, root, show, hudPointer, pointer } = await mount();
    const settle = () => act(async () => void vi.advanceTimersByTime(300));
    await show(take({ locked: true }));
    await act(async () => void document.dispatchEvent(Object.assign(new window.Event("pointermove"), { clientX: 500, clientY: 40 })));
    pointer.on = true;
    await settle();
    expect(hudPointer.mock.lastCall).toEqual([true]);
    hudPointer.mockClear();
    await show(take({ locked: true, level: 0.9 }));
    await settle();
    expect(hudPointer).not.toHaveBeenCalled();
    await show({ kind: "pasted" }); // shrinks away from the resting pointer
    pointer.on = false;
    await settle();
    expect(hudPointer.mock.calls).toEqual([[false]]);
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it("animates its width between states, not on a new level, and not under reduced motion", async () => {
    const { window, root, show } = await mount();
    let width = 200;
    const animate = vi.fn();
    Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => width });
    Object.assign(window.HTMLElement.prototype, { animate });
    await show(take());
    width = 300;
    await show(take({ level: 0.9 }));
    expect(animate).not.toHaveBeenCalled();
    await show({ kind: "transcribing" });
    expect(animate.mock.calls[0]![0].map((frame: { inlineSize: string }) => frame.inlineSize)).toEqual(["200px", "300px"]);
    width = 100;
    await show({ kind: "pasted", reduceMotion: true } as HudView);
    expect(animate).toHaveBeenCalledTimes(1);
    delete (window.HTMLElement.prototype as { animate?: unknown }).animate;
    delete (window.HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth;
    await act(async () => root.unmount());
  });
});
