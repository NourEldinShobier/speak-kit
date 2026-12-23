import { beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Shell, UiHandlers, UiModel } from "../../shared/ui-types";
import { installDom } from "../../testing/dom";
import { Launcher } from "./launcher";

const settingsLauncher = { enabled: true, y: 0.5 } as const;
const model = (over: Partial<UiModel> = {}): UiModel => ({
  status: "idle",
  elapsedMs: 0,
  totalMs: 0,
  speed: 1.2,
  voice: "af_heart",
  voiceName: "Heart",
  estimate: () => 90_000,
  dark: false,
  engineAsleep: false,
  showDock: true,
  alwaysDock: false,
  launcher: { ...settingsLauncher },
  showBubble: true,
  showGutter: true,
  readerOpen: false,
  voiceOpen: false,
  dismissed: false,
  ...over,
});

let calls: string[];
let host: HTMLElement;
let root: HTMLElement;
let launcher: Launcher;

const handlers = () =>
  new Proxy({} as UiHandlers, {
    get:
      (_, k) =>
      (...a: unknown[]) =>
        calls.push([String(k), ...a.map((x) => (x instanceof Element ? `#${x.id}` : String(x)))].join(" ")),
  });

const setup = (m = model()) => {
  host = document.createElement("div");
  root = document.createElement("div");
  host.append(root);
  document.body.append(host);
  const shell: Shell = {
    host,
    root,
    width: 1280,
    height: 720,
    popover: null,
    togglePopover: () => {},
    closePopover: () => {},
    placeHostAfter: (n) => calls.push(`placeHostAfter ${n ? (n as Element).id : "end"}`),
  };
  launcher = new Launcher({ shell, hd: handlers(), model: m, dockEl: () => null });
  launcher.render(m);
  return m;
};
const $ = (sel: string) => root.querySelector<HTMLElement>(sel);
const click = (el: Element | null) => el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

beforeEach(() => {
  installDom();
  Object.assign(globalThis, { innerHeight: 720, requestAnimationFrame: (f: () => void) => setTimeout(f, 0) });
  calls = [];
});

describe("resting tab", () => {
  test("an idle launcher rests as a focusable tab at the saved height; click only opens the player", () => {
    setup();
    const tab = $("[data-sk=launcher-tab]")!;
    expect([tab.className, tab.style.top, tab.getAttribute("role"), tab.getAttribute("aria-label")]).toEqual(["sk-tab", "360px", "button", "Open the player"]);
    expect($("[data-sk=launcher-pill]")).toBeNull();
    click(tab);
    expect(calls).toEqual(["openPlayer"]);
  });

  test("while reading, the tab goes away and the bottom player is the reading UI", () => {
    setup(model({ status: "playing" }));
    expect($("[data-sk=launcher-tab]")).toBeNull();
    expect($("[data-sk=launcher-pill]")).toBeNull();
  });

  test("a launcher turned off by a site rule leaves nothing in the page", () => {
    setup(model({ launcher: null }));
    expect($("[data-sk=launcher-tab]")).toBeNull();
  });
});

describe("selection bubble", () => {
  const rect = { left: 400, top: 300, right: 500, bottom: 320, width: 100, height: 20 } as DOMRect;

  test("holds Listen, voice, speed and copy in that order, with their names", () => {
    setup();
    launcher.showBubble(rect);
    const parts = [...$("[data-sk=bubble]")!.querySelectorAll<HTMLElement>("button")].map((b) => [b.dataset.sk, b.getAttribute("aria-label"), b.textContent]);
    expect(parts).toEqual([
      ["bubble-listen", "Listen to selection", "Listen"],
      ["bubble-voice", "Voice Heart", "Heart"],
      ["bubble-settings", "Speed 1.2x", "1.2x"],
      ["bubble-copy", "Copy selection", ""],
    ]);
  });

  test("Listen reads the selection and closes the bubble; copy reports Copied", () => {
    setup();
    launcher.showBubble(rect);
    expect(launcher.bubbleVisible).toBe(true);
    expect(calls).toEqual(["warm selection"]);
    click($("[data-sk=bubble-copy]"));
    expect(calls).toEqual(["warm selection", "copySelection"]);
    expect($("[data-sk=toast]")!.textContent).toContain("Copied");
    expect(launcher.bubbleVisible).toBe(false);
    launcher.showBubble(rect);
    click($("[data-sk=bubble-listen]"));
    expect(calls.at(-1)).toBe("readSelection");
  });

  test("is not shown when the model turns it off", () => {
    setup(model({ showBubble: false }));
    launcher.showBubble(rect);
    expect(launcher.bubbleVisible).toBe(false);
  });
});

describe("paragraph button", () => {
  const paragraph = () => {
    const p = document.createElement("p");
    p.id = "para";
    document.body.append(p);
    p.getBoundingClientRect = () => ({ left: 100, top: 100, right: 700, bottom: 160, width: 600, height: 60, x: 100, y: 100, toJSON() {} });
    return p;
  };

  test("shows Read from here next to the paragraph and reads from it on click", () => {
    setup();
    const p = paragraph();
    launcher.showGutter(p);
    const btn = $("[data-sk=gutter-play]")!;
    expect([btn.getAttribute("aria-label"), btn.style.left, btn.style.top]).toEqual(["Read from here", "52px", "102px"]);
    click(btn);
    expect(calls).toContain("readFromHere #para");
    expect($("[data-sk=gutter-play]")).toBeNull();
  });

  test("the paragraph being read says so and ignores clicks", () => {
    const p = paragraph();
    setup(model({ status: "playing", readingBlock: p }));
    launcher.showGutter(p);
    const btn = $("[data-sk=gutter-play]")!;
    expect([btn.getAttribute("aria-label"), btn.getAttribute("aria-disabled")]).toEqual(["Reading this paragraph", "true"]);
    click(btn);
    expect(calls.filter((c) => c.startsWith("readFromHere"))).toEqual([]);
  });

  test("reached by keyboard, the host moves next to the focused element and goes back to the end when the button goes", () => {
    setup();
    const p = paragraph();
    const link = document.createElement("a");
    link.id = "lk";
    p.append(link);
    launcher.showGutter(p, link);
    expect(calls).toEqual(["placeHostAfter lk"]);
    launcher.showGutter(null);
    expect(calls).toEqual(["placeHostAfter lk", "placeHostAfter end"]);
  });

  test("Escape dismisses it once, and it does not come back for the same paragraph until another is entered", () => {
    setup();
    const p = paragraph();
    const q = paragraph();
    launcher.showGutter(p);
    expect(launcher.dismissGutter()).toBe(true);
    expect($("[data-sk=gutter-play]")).toBeNull();
    expect(launcher.dismissGutter()).toBe(false);
    launcher.showGutter(p);
    expect($("[data-sk=gutter-play]")).toBeNull();
    launcher.showGutter(q);
    expect($("[data-sk=gutter-play]")).not.toBeNull();
  });

  test("is not shown when the model turns it off", () => {
    setup(model({ showGutter: false }));
    launcher.showGutter(paragraph());
    expect($("[data-sk=gutter-play]")).toBeNull();
  });
});

describe("toast and back pill", () => {
  test("a toast with an action runs it and goes away", () => {
    setup();
    const run = vi.fn();
    launcher.toast("Added to the queue", "ok", { label: "View queue", run });
    expect($("[data-sk=toast]")!.getAttribute("role")).toBe("status");
    click($("[data-sk=toast-action]"));
    expect(run).toHaveBeenCalledOnce();
    expect($("[data-sk=toast]")).toBeNull();
  });

  test("an error toast is an alert; Back to current appears, flips below and calls the handler", () => {
    setup();
    launcher.toast("Could not read", "err");
    expect($("[data-sk=toast]")!.getAttribute("role")).toBe("alert");
    launcher.showBack(true, true);
    expect($("[data-sk=back-to-current]")!.classList.contains("is-down")).toBe(true);
    click($("[data-sk=back-to-current]"));
    expect(calls).toEqual(["backToCurrent"]);
    launcher.showBack(false);
    expect($("[data-sk=back-to-current]")).toBeNull();
  });
});
