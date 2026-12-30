import { describe, expect, it } from "vite-plus/test";
import type { KeyEvent } from "@speakkit/dictation";
import { parseConfig } from "../../shared/schemas";
import { createHotkeys, type HotkeyLayout } from "./hotkey-source";
import { errorView, hudViewFor } from "./hud-view";
import { coreSettings, hotkeyLayout } from "./service-support";
import { VK, type Chord, type HotkeyHandlers, type HotkeySource } from "./types";

const LAYOUT: HotkeyLayout = { hotkey: "ControlRight", pasteLast: "", learn: "", second: "", cancelKey: "Escape" };

function rig(down = new Set<number>()) {
  let handlers: HotkeyHandlers | undefined;
  let chord: Chord | undefined;
  let extras: Record<string, Chord> = {};
  let starts = 0;
  const os: HotkeySource = {
    get active() {
      return !!handlers;
    },
    start(c, h) {
      starts++;
      chord = c;
      handlers = h;
      return { ok: true };
    },
    stop() {
      handlers = undefined;
    },
    grab() {},
    resync() {},
    setExtraChords: (c) => void (extras = { ...c }),
    anyKeyDown: () => down.size > 0,
  };
  const timers: (() => void)[] = [];
  const events: KeyEvent[] = [];
  let changes = 0;
  const hk = createHotkeys({ os, now: () => 5, changed: () => void changes++, after: (_ms, fn) => (timers.push(fn), () => undefined) });
  void hk.subscribe((e) => (events.push(e), true));
  return {
    hk,
    down,
    events,
    starts: () => starts,
    chord: () => chord,
    extras: () => extras,
    push: (e: Parameters<HotkeyHandlers["onEvent"]>[0]) => handlers?.onEvent(e),
    fireTimer: () => timers.splice(0).forEach((f) => f()),
    changes: () => changes,
  };
}

describe("several shortcuts through the source", () => {
  it("registers nothing for an unset shortcut", () => {
    const r = rig();
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    expect(r.extras()).toEqual({});
  });

  it("registers the paste last chord once it is set", () => {
    const r = rig();
    r.hk.layout({ ...LAYOUT, pasteLast: "ControlLeft+AltLeft+KeyV" });
    r.hk.enable(true);
    expect(r.extras()).toEqual({ pasteLast: { keys: [VK.leftCtrl, VK.leftAlt, 0x56] } });
  });

  it("names the dictation chord after its shortcut and ignores events of chords it did not register", () => {
    const r = rig();
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    r.push({ kind: "down", chord: "other" });
    r.push({ kind: "down" });
    r.push({ kind: "up" });
    expect(r.events.map((e) => `${e.key}:${e.down}`)).toEqual(["ControlRight:true", "ControlRight:false"]);
  });

  it("calls the paste-last handler on press only, and never reports it as a dictation key", () => {
    const r = rig();
    let calls = 0;
    r.hk.onPasteLast(() => void calls++);
    r.hk.layout({ ...LAYOUT, pasteLast: "ControlLeft+AltLeft+KeyV" });
    r.hk.enable(true);
    r.push({ kind: "down", chord: "pasteLast" });
    r.push({ kind: "up", chord: "pasteLast" });
    expect(calls).toBe(1);
    expect(r.events).toEqual([]);
  });

  it("registers the learn chord once it is set, and calls its handler on press only", () => {
    const r = rig();
    let calls = 0;
    r.hk.onLearn(() => void calls++);
    r.hk.layout({ ...LAYOUT, learn: "ControlLeft+AltLeft+KeyL" });
    r.hk.enable(true);
    expect(r.extras()).toEqual({ learn: { keys: [VK.leftCtrl, VK.leftAlt, 0x4c] } });
    r.push({ kind: "down", chord: "learn" });
    r.push({ kind: "up", chord: "learn" });
    expect(calls).toBe(1);
    expect(r.events).toEqual([]);
  });

  it("reports another key typed while the second key is down, but leaves a grabbed cancel key to the main chord", () => {
    const r = rig();
    r.hk.layout({ ...LAYOUT, second: "ShiftRight" });
    r.hk.enable(true);
    r.push({ kind: "down", chord: "second" });
    r.push({ kind: "other", vk: 0x41, chord: "second" });
    r.hk.setCancelGrab(true);
    r.push({ kind: "other", vk: 0x1b, chord: "second" });
    expect(r.events.map((e) => `${e.key}:${e.down}`)).toEqual(["ShiftRight:true", "KeyA:true"]);
  });

  it("reports the configured cancel key by its name", () => {
    const r = rig();
    r.hk.layout({ ...LAYOUT, cancelKey: "F10" });
    r.hk.enable(true);
    r.push({ kind: "grabbed", vk: 0x79 });
    expect(r.events[0]).toMatchObject({ key: "F10", down: true });
  });

  it("never lets the keys through to other programs, whatever the hook is given", () => {
    const r = rig();
    r.hk.layout({ ...LAYOUT, pasteLast: "F8" });
    r.hk.enable(true);
    expect(r.chord()).toEqual({ keys: [VK.rightCtrl] });
    expect(r.extras().pasteLast).toEqual({ keys: [0x77] });
  });

  it("does not take a shortcut that has no dictation key", () => {
    const r = rig();
    r.hk.layout({ ...LAYOUT, hotkey: "" });
    expect(r.hk.enable(true)).toBe(false);
  });
});

describe("pause all shortcuts", () => {
  it("removes the hook at once and puts it back when no key is held", () => {
    const r = rig();
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    expect(r.hk.active).toBe(true);
    r.hk.pause(true);
    expect(r.hk.paused).toBe(true);
    expect(r.hk.active).toBe(false);
    r.hk.pause(false);
    expect(r.hk.paused).toBe(false);
    expect(r.hk.active).toBe(true);
    expect(r.changes()).toBe(1);
  });

  it("waits for held keys before resuming, so a key held through the pause never counts as a press", () => {
    const r = rig(new Set([VK.rightCtrl]));
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    r.hk.pause(true);
    r.hk.pause(false);
    expect(r.hk.paused).toBe(true);
    expect(r.hk.active).toBe(false);
    r.fireTimer();
    expect(r.hk.paused).toBe(true);
    r.down.clear();
    r.fireTimer();
    expect(r.hk.paused).toBe(false);
    expect(r.hk.active).toBe(true);
  });

  it("a second pause while waiting to resume keeps it paused", () => {
    const r = rig(new Set([A_KEY]));
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    r.hk.pause(true);
    r.hk.pause(false);
    r.hk.pause(true);
    r.down.clear();
    r.fireTimer();
    expect(r.hk.paused).toBe(true);
    expect(r.hk.active).toBe(false);
  });

  it("layout changes and enabling while paused install nothing", () => {
    const r = rig();
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    r.hk.pause(true);
    const before = r.starts();
    r.hk.layout({ ...LAYOUT, hotkey: "F9" });
    r.hk.enable(true);
    expect(r.starts()).toBe(before);
    r.hk.pause(false);
    expect(r.chord()).toEqual({ keys: [0x78] });
  });

  it("starts unpaused", () => {
    expect(rig().hk.paused).toBe(false);
  });

  it("resuming when not paused does nothing", () => {
    const r = rig();
    r.hk.layout(LAYOUT);
    r.hk.enable(true);
    const before = r.starts();
    r.hk.pause(false);
    expect(r.starts()).toBe(before);
  });
});

const A_KEY = 0x41;

describe("settings to the hook and the core", () => {
  const cfg = (d: object) => parseConfig({ dictation: d }).dictation;

  it("passes every shortcut to the core", () => {
    expect(coreSettings(cfg({ hotkey: "F9", mode: "tap-or-hold", pasteLastHotkey: "F7", cancelKey: "F10" }))).toMatchObject({
      hotkey: "F9",
      mode: "tap-or-hold",
      pasteLastKey: "F7",
      cancelKey: "F10",
    });
  });

  it("ignores removed settings that a saved file still has", () => {
    const old = {
      hotkey: "F9",
      shareHotkey: true,
      secondHotkey: "F8",
      mouseButton: "Mouse4",
      mode: "hold-only",
      pauseRules: { mode: "block", apps: ["game.exe"], fullscreen: true },
      transformHotkey: "F6",
    };
    expect(hotkeyLayout(cfg(old))).toEqual({ hotkey: "F9", pasteLast: "ControlLeft+AltLeft+KeyV", learn: "", second: "", cancelKey: "Escape" });
    expect(cfg(old)).not.toHaveProperty("shareHotkey");
    expect(cfg(old)).not.toHaveProperty("secondHotkey");
    expect(cfg(old)).not.toHaveProperty("mouseButton");
    expect(cfg(old)).not.toHaveProperty("pauseRules");
    expect(cfg(old)).not.toHaveProperty("transformHotkey");
  });
});

describe("pills for activation", () => {
  it("names the feature that holds the microphone", () => {
    expect(errorView("mic-in-use", false, { owner: "Voice chat" })).toMatchObject({ kind: "notice", text: "Voice chat is using the microphone" });
    expect(errorView("mic-in-use", false)).toMatchObject({ text: "Another app is using the microphone" });
    expect(
      hudViewFor({ state: { status: "error", code: "mic-in-use", owner: "Voice chat" }, hotkey: "F9", platform: "win32" as const, startedAt: 0, level: 0, insertedAsCopy: false, canRetry: false }),
    ).toMatchObject({
      text: "Voice chat is using the microphone",
    });
  });

  it("shows the cancel key while a toggled or locked recording runs, and not in a held one", () => {
    const base = { hotkey: "F9", platform: "win32" as const, startedAt: 0, level: 0, insertedAsCopy: false, canRetry: false, cancelLabel: "Esc" };
    expect(hudViewFor({ ...base, state: { status: "recording", mode: "toggle" } })).toMatchObject({ cancel: "Esc" });
    expect(hudViewFor({ ...base, state: { status: "recording", mode: "hold" } })).not.toHaveProperty("cancel");
    expect(hudViewFor({ ...base, state: { status: "locked" } })).toMatchObject({ cancel: "Esc" });
  });

  it("offers Undo after a cancel that can be undone", () => {
    const base = { hotkey: "F9", platform: "win32" as const, startedAt: 0, level: 0, insertedAsCopy: false, canRetry: false };
    expect(hudViewFor({ ...base, state: { status: "idle", notice: { kind: "cancelled", undoable: true } } })).toEqual({
      kind: "notice",
      text: "Cancelled",
      icon: "cancelled",
      action: { label: "Undo", id: "undo-cancel" },
    });
    expect(hudViewFor({ ...base, state: { status: "idle", notice: { kind: "cancelled" } } })).toEqual({ kind: "notice", text: "Cancelled", icon: "cancelled" });
  });
});
