import { describe, expect, it, vi } from "vite-plus/test";
import type { ReactElement } from "react";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});
vi.mock("./i18n", async (original) => {
  const m = await original<typeof import("./i18n")>();
  return { ...m, useT: () => m.ENGLISH };
});

import { appState } from "./app-state.fixture";
import { QuitDialog } from "./QuitDialog";
import { shellReducer, initShell } from "./shell-model";

const dialog = (recording: boolean) => QuitDialog({ s: appState(), open: true, playing: false, recording, onClose: () => {} }) as ReactElement<{ children: ReactElement[] }>;
const text = (e: ReactElement<{ sub?: string; children: ReactElement[] }>) => JSON.stringify([e.props.sub, e.props.children]);

describe("quit dialog", () => {
  it("lists a recording dictation with its cost and leads with it", () => {
    expect(text(dialog(true))).toContain("A dictation is recording.");
    expect(text(dialog(true))).toContain("quit-list");
    expect(text(dialog(false))).not.toContain("A dictation is recording.");
  });
  it("the shell remembers the flag only while the dialog is open", () => {
    const open = shellReducer(initShell(), { type: "quit", open: true, recording: true });
    expect(open.quitRecording).toBe(true);
    expect(shellReducer(open, { type: "quit", open: false }).quitRecording).toBe(false);
  });
});
