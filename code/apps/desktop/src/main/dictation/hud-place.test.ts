import { describe, expect, it } from "vite-plus/test";
import type { HudView } from "../../shared/dictation/contract";
import { drawn, hudPosition, mouseMode } from "./hud-place";

const area = { x: 1920, y: 0, width: 2560, height: 1400 };
const size = { width: 640, height: 80 };

describe("hudPosition", () => {
  it("centres the window 20 px above the bottom of the display, so the 48px pill stays 36 px up", () => {
    expect(hudPosition(area, size, "bottom")).toEqual({ x: 2880, y: 1300 });
  });
  it("centres the window 20 px below the top of the display", () => {
    expect(hudPosition(area, size, "top")).toEqual({ x: 2880, y: 20 });
  });
  it("follows a work area that starts below a taskbar at the top", () => {
    expect(hudPosition({ x: 0, y: 40, width: 1000, height: 700 }, size, "top")).toEqual({ x: 180, y: 60 });
  });
  it("places the pill on a display left of and above the primary one, where coordinates are negative", () => {
    const left = { x: -1707, y: -120, width: 1707, height: 960 };
    expect(hudPosition(left, size, "bottom")).toEqual({ x: -1173, y: 740 });
    expect(hudPosition(left, size, "top")).toEqual({ x: -1173, y: -100 });
  });
  it("places the pill on the primary display at scale 1 and on a scaled one next to it, each by its own work area", () => {
    const primary = { x: 0, y: 0, width: 1920, height: 1040 };
    const scaled = { x: 1920, y: 0, width: 1280, height: 672 };
    expect(hudPosition(primary, size, "bottom")).toEqual({ x: 640, y: 940 });
    expect(hudPosition(scaled, size, "bottom")).toEqual({ x: 2240, y: 572 });
  });
  it("rounds to whole pixels on an odd width", () => {
    expect(hudPosition({ x: 0, y: 0, width: 1001, height: 700 }, size, "bottom").x).toBe(181);
  });
});

describe("drawn", () => {
  const views: HudView[] = [
    { kind: "ready", hotkey: "x" },
    { kind: "recording", locked: false, startedAt: 0, level: 0, hotkey: "x" },
    { kind: "transcribing" },
    { kind: "pasted" },
    { kind: "copied", reason: "clipboard" },
    { kind: "notice", text: "t" },
    { kind: "error", text: "e", icon: "alert-triangle" },
  ];
  it("draws everything while the indicator is top or bottom", () => {
    expect(views.every((v) => drawn("top", v) && drawn("bottom", v))).toBe(true);
  });
  it("hides the recording indicator when it is off, and keeps what needs reading", () => {
    expect(views.filter((v) => drawn("off", v)).map((v) => v.kind)).toEqual(["copied", "notice", "error"]);
  });
  it("keeps the skip button of the rewrite even when the indicator is off, because the cancel key is taken then", () => {
    expect(drawn("off", { kind: "transcribing", skip: { label: "Skip", id: "skip-rewrite" } })).toBe(true);
  });
});

describe("mouseMode", () => {
  it("forwards the mouse for a failure with a button and the skip button of the rewrite", () => {
    const skip = { label: "Skip", id: "skip-rewrite" } as const;
    expect(mouseMode({ kind: "transcribing", skip })).toBe("forward");
    expect(mouseMode({ kind: "error", text: "e", icon: "alert-triangle", action: { label: "Try again", id: "retry" } })).toBe("forward");
  });
  it("forwards the mouse for a notice with a button, not for one without", () => {
    expect(mouseMode({ kind: "notice", text: "Cancelled", icon: "cancelled", action: { label: "Undo", id: "undo-cancel" } })).toBe("forward");
    expect(mouseMode({ kind: "notice", text: "Keyboard reconnected", detail: "Tap x to finish" })).toBe("ignore");
  });
  it("forwards the mouse for a recording, whose buttons need it", () => {
    expect(mouseMode({ kind: "recording", locked: false, startedAt: 0, level: 0, hotkey: "x" })).toBe("forward");
  });
  it("lets the mouse through everywhere else", () => {
    expect([{ kind: "transcribing" }, { kind: "error", text: "e", icon: "alert-triangle" }, ].map((v) => mouseMode(v as HudView))).toEqual(["ignore", "ignore"]);
    expect(["pasted", "copied"].map((kind) => mouseMode({ kind } as HudView))).toEqual(["forward", "forward"]);
  });
});
