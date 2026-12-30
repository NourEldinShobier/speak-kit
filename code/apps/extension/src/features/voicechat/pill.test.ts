import type { VoiceView } from "@speakkit/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Shell } from "../../shared/ui-types";
import { installDom } from "../../testing/dom";
import { VoicePill } from "./pill";

let root: HTMLElement;
let pill: VoicePill;
beforeEach(() => {
  installDom();
  Object.assign(globalThis, { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) }); // reduced motion: no timers
  root = document.createElement("div");
  document.body.append(root);
  const shell: Shell = { host: root, root, width: 1280, height: 720, popover: null, togglePopover: () => {}, closePopover: () => {}, placeHostAfter: () => {} };
  pill = new VoicePill(shell, { mute() {}, end() {}, act() {} });
});
afterEach(() => vi.useRealTimers());

const view = (phase: VoiceView["phase"], more: Partial<VoiceView> = {}): VoiceView => ({ phase, muted: false, ...more });
const shown = () => root.querySelector("[data-sk=voice-pill]")?.getAttribute("data-phase");
const live = () => root.querySelector("[data-sk=voice-live]");

describe("the page-changed notice", () => {
  test("replaces the grid in every phase where the user is talking", () => {
    for (const phase of ["listening", "idle", "thinking", "speaking"] as const) {
      pill.render(view(phase), "page-changed");
      expect(shown()).toBe("problem");
      expect(root.querySelector("[data-sk=voice-text]")?.textContent).toBe("Page changed");
    }
  });

  test("never covers a warning, a reconnect, a connect or an error", () => {
    pill.render(view("idle-warning", { secondsLeft: 20 }), "page-changed");
    expect(shown()).toBe("idle-warning");
    pill.render(view("reconnecting", { attempt: 2 }), "page-changed");
    expect(shown()).toBe("reconnecting");
    pill.render(view("connecting"), "page-changed");
    expect(shown()).toBe("connecting");
    pill.render(view("ended", { problem: "offline" }), "page-changed");
    expect(root.querySelector("[data-sk=voice-text]")?.textContent).toBe("You are offline");
    pill.render(view("idle"), "page-changed"); // back to talking: the notice comes back
    expect(root.querySelector("[data-sk=voice-text]")?.textContent).toBe("Page changed");
  });
});

describe("the live region", () => {
  test("is one element outside the pill that survives every rebuild and says each change", () => {
    pill.render(view("idle"));
    const region = live();
    expect(region?.getAttribute("role")).toBe("status");
    expect(root.querySelector("[data-sk=voice-pill]")?.contains(region)).toBe(false);
    expect(region?.textContent).toBe("Ready. Say something.");
    const said: string[] = [];
    for (const [v, n] of [
      [view("idle-warning", { secondsLeft: 30 }), undefined],
      [view("reconnecting", { attempt: 1 }), undefined],
      [view("ended", { problem: "no-credit" }), undefined],
      [view("ended"), undefined],
      [view("idle"), "page-changed" as const],
    ] as const) {
      pill.render(v, n);
      expect(live()).toBe(region);
      said.push(region?.textContent ?? "");
    }
    expect(said).toEqual(["Still there?", "Reconnecting, 1 of 5", "No credit left", "Ended", "Page changed"]);
  });

  test("goes away with the pill", () => {
    pill.render(view("idle"));
    pill.destroy();
    expect(live()).toBeNull();
  });
});

describe("the usage line", () => {
  const text = (sk: string) => root.querySelector(`[data-sk=${sk}]`)?.textContent;

  test("is a second line of the ended pill, said by the live region, and absent without usage or after a problem", () => {
    pill.render(view("ended", { usage: { costUsd: 0.1234, seconds: 250 } }));
    expect([text("voice-text"), text("voice-usage"), live()?.textContent]).toEqual(["Ended", "about $0.12 · 4 min", "Ended. about $0.12 · 4 min"]);
    pill.render(view("ended"));
    expect(root.querySelector("[data-sk=voice-usage]")).toBeNull();
    pill.render(view("ended", { problem: "offline", usage: { costUsd: 1 } }));
    expect(root.querySelector("[data-sk=voice-usage]")).toBeNull();
  });

  test("the cost warning is a notice with an end button, and the capped end says so", () => {
    pill.render(view("cost-warning"));
    expect([shown(), text("voice-text")]).toEqual(["cost-warning", "Cost limit reached. Ending soon"]);
    expect(root.querySelector("[data-sk=voice-end]")).not.toBeNull();
    pill.render(view("ended", { usage: { costUsd: 0.5, capped: true } }));
    expect(text("voice-text")).toBe("Cost limit reached. Ended");
  });
});

describe("keys and the headphones button", () => {
  // linkedom events ignore the key fields of the init dictionary
  const key = (init: Partial<KeyboardEvent>) => document.dispatchEvent(Object.assign(new Event("keydown", { bubbles: true, cancelable: true }), init));
  const make = (hd: Partial<ConstructorParameters<typeof VoicePill>[1]>) => {
    const end = vi.fn();
    const p = new VoicePill(
      { host: root, root, width: 1280, height: 720, popover: null, togglePopover: () => {}, closePopover: () => {}, placeHostAfter: () => {} },
      { mute() {}, end, act() {}, ...hd },
    );
    p.render(view("listening"));
    return { end, p };
  };

  test("Esc and Alt+Shift+V end voice mode, Esc during IME composition does not", () => {
    const { end, p } = make({});
    key({ key: "Escape", isComposing: true });
    expect(end).not.toHaveBeenCalled();
    key({ key: "Escape" });
    key({ key: "V", code: "KeyV", altKey: true, shiftKey: true });
    expect(end).toHaveBeenCalledTimes(2);
    p.destroy();
  });

  test("the headphones button exists only with a handler, and reports its state", () => {
    const none = make({});
    expect(root.querySelector("[data-sk=voice-deafen]")).toBeNull();
    none.p.destroy();
    const deafen = vi.fn();
    const { p } = make({ deafen });
    root.querySelector<HTMLButtonElement>("[data-sk=voice-deafen]")?.click();
    expect(deafen).toHaveBeenCalledWith(true);
    p.destroy();
  });

  test("the headphones button starts from the controller's state", () => {
    const { p } = make({ deafen() {}, deafened: () => true });
    expect(root.querySelector("[data-sk=voice-deafen]")?.getAttribute("aria-pressed")).toBe("true");
    p.destroy();
  });
});

describe("the Talk side of the switch", () => {
  test("starts again on an ended or failed bar, and does nothing while the conversation is open", () => {
    const talk = vi.fn();
    const own = new VoicePill(
      { host: root, root, width: 1280, height: 720, popover: null, togglePopover: () => {}, closePopover: () => {}, placeHostAfter: () => {} },
      { mute() {}, end() {}, act() {}, talk },
    );
    const press = () => (root.querySelector("[data-sk=voice-talk]") as HTMLElement).click();
    own.render(view("idle"));
    press();
    expect(talk).toHaveBeenCalledTimes(0);
    own.render(view("ended"));
    press();
    own.render(view("ended", { problem: "offline" }));
    press();
    expect(talk).toHaveBeenCalledTimes(2);
    own.destroy();
  });
});
