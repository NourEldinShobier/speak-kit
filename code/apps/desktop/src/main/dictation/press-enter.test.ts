import { describe, expect, it } from "vitest";
import { createInserter } from "./inserter";
import type { ClipboardPort } from "./restore-guard";
import type { InputPort } from "./types";

function setup(over: { pid?: number; exe?: string; keys?: boolean; moved?: boolean; typed?: "done" | "stopped" } = {}) {
  const log: string[] = [];
  let clip = "old";
  let pasted = false;
  const input = {
    foreground: () => ({ hwnd: over.moved && pasted ? "2" : "1", exe: over.exe ?? "slack.exe", pid: over.pid, elevated: false }),
    passwordFocused: () => false,
    heldModifiers: () => [],
    pressPaste: () => ((pasted = true), log.push("paste"), over.keys ?? true),
    pressEnter: () => (log.push("enter"), true),
    type: async () => over.typed ?? "done",
  } as unknown as InputPort;
  const port = { readText: async () => clip, writeText: async (t: string) => void (clip = t) } as unknown as ClipboardPort;
  const guardClip = { ...port, snapshot: async () => clip, restore: async (s: unknown) => void (clip = s as string), sequence: () => 0 } as unknown as ClipboardPort;
  return { log, inserter: createInserter({ input, clip: guardClip, sleep: async () => {} }) };
}

describe("Enter after dictation", () => {
  it("is not sent unless asked for", async () => {
    const { log, inserter } = setup();
    await inserter.insert("hi", { mode: "keep" });
    expect(log).toEqual(["paste"]);
  });

  it("follows the paste, exactly once", async () => {
    const { log, inserter } = setup();
    expect(await inserter.insert("hi", { mode: "keep", submit: true })).toEqual({ status: "pasted" });
    expect(log).toEqual(["paste", "enter"]);
  });

  it("follows typing that finished, not typing that was stopped", async () => {
    const done = setup();
    await done.inserter.insert("hi", { mode: "type", submit: true });
    expect(done.log).toEqual(["enter"]);
    const stopped = setup({ typed: "stopped" });
    await stopped.inserter.insert("hi", { mode: "type", submit: true });
    expect(stopped.log).not.toContain("enter");
  });

  it("is held back by Esc during the wait", async () => {
    const log: string[] = [];
    const input = {
      foreground: () => ({ hwnd: "1", exe: "slack.exe", elevated: false }),
      passwordFocused: () => false,
      heldModifiers: () => [],
      pressPaste: () => true,
      pressEnter: () => (log.push("enter"), true),
    } as unknown as InputPort;
    const clip = { readText: async () => "", writeText: async () => {}, snapshot: async () => "", restore: async () => {}, sequence: () => 0 } as unknown as ClipboardPort;
    const inserter = createInserter({ input, clip, sleep: async () => inserter.cancelTyping() });
    await inserter.insert("hi", { mode: "keep", submit: true });
    expect(log).toEqual([]);
  });

  it("is held back while Shift is still down", async () => {
    const log: string[] = [];
    let held: string[] = [];
    const input = {
      foreground: () => ({ hwnd: "1", exe: "slack.exe", elevated: false }),
      passwordFocused: () => false,
      heldModifiers: () => held,
      pressPaste: () => true,
      pressEnter: () => (log.push("enter"), true),
    } as unknown as InputPort;
    const clip = { readText: async () => "", writeText: async () => {}, snapshot: async () => "", restore: async () => {}, sequence: () => 0 } as unknown as ClipboardPort;
    const inserter = createInserter({ input, clip, sleep: async () => void (held = ["shift"]) });
    await inserter.insert("hi", { mode: "keep", submit: true });
    expect(log).toEqual([]);
  });

  it("takes the cancel key for the wait before Enter, and gives it back", async () => {
    const log: string[] = [];
    const input = {
      foreground: () => ({ hwnd: "1", exe: "slack.exe", elevated: false }),
      passwordFocused: () => false,
      heldModifiers: () => [],
      pressPaste: () => true,
      pressEnter: () => (log.push("enter"), true),
    } as unknown as InputPort;
    const clip = { readText: async () => "", writeText: async () => {}, snapshot: async () => "", restore: async () => {}, sequence: () => 0 } as unknown as ClipboardPort;
    const inserter = createInserter({ input, clip, onTyping: (on) => log.push(`grab ${on}`), sleep: async () => void log.push("wait") });
    await inserter.insert("hi", { mode: "keep", submit: true });
    expect(log).toEqual(["grab true", "wait", "grab false", "enter"]);
  });

  it.each([
    ["VS Code", { exe: "Code.exe" }, "keep"],
    ["VS Code Insiders", { exe: "Code - Insiders.exe" }, "keep"],
    ["Cursor", { exe: "Cursor.exe" }, "keep"],
    ["Windsurf", { exe: "Windsurf.exe" }, "keep"],
    ["VSCodium", { exe: "VSCodium.exe" }, "keep"],
    ["a JetBrains IDE", { exe: "idea64.exe" }, "keep"],
    ["Visual Studio", { exe: "devenv.exe" }, "keep"],
    ["a terminal", { exe: "powershell.exe" }, "keep"],
    ["a terminal that pastes with Ctrl+Shift+V", { exe: "WindowsTerminal.exe" }, "keep"],
    ["MobaXterm", { exe: "MobaXterm.exe" }, "keep"],
    ["portable MobaXterm", { exe: "MobaXterm_Personal_24.2.exe" }, "keep"],
    ["Termius", { exe: "Termius.exe" }, "keep"],
    ["Xshell", { exe: "Xshell.exe" }, "keep"],
    ["SecureCRT", { exe: "SecureCRT.exe" }, "keep"],
    ["Speak Kit's own window", { pid: process.pid }, "keep"],
    ["rejected keys", { keys: false }, "keep"],
    ["a window that changed after the paste", { moved: true }, "keep"],
    ["copy only", {}, "copy"],
  ] as const)("is not sent for %s", async (_, over, mode) => {
    const { log, inserter } = setup(over);
    await inserter.insert("hi", { mode, submit: true });
    expect(log).not.toContain("enter");
  });
});
