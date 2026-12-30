import { describe, expect, it, vi } from "vite-plus/test";
import { isValidElement, type ReactElement } from "react";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});
vi.mock("../../i18n", async (original) => {
  const m = await original<typeof import("../../i18n")>();
  return { ...m, useT: () => m.ENGLISH };
});

import { SystemDialog, systemDialogFor, systemDialogFromEvent, type SystemDialogActions, type SystemDialogState } from "./SystemDialogs";

const fn = () => {};
const actions: SystemDialogActions = { onClose: fn, manageStorage: fn, chooseFolder: fn, openVoices: fn, repair: fn, uploadFile: fn, openWindowsSettings: fn, cancelRepair: fn };
const modal = (state: SystemDialogState) =>
  SystemDialog({ state, actions }) as ReactElement<{ title: string; iconTone?: string; footer: ReactElement<{ children: ReactElement<{ children: string }>[] }> }>;

describe("system dialogs", () => {
  it("K3 low disk: neutral Manage storage, then primary Choose another folder", () => {
    const m = modal({ kind: "low-disk", model: "Chatterbox", need: "2.4 GB", free: "1.1 GB", drive: "E:\\" });
    expect(m.props.title).toBe("Not enough disk space");
    expect(m.props.footer.props.children.map((b) => b.props.children)).toEqual(["Manage storage", "Choose another folder"]);
  });

  it("K4 checksum: red tile, Open Voices then Repair", () => {
    const m = modal({ kind: "checksum", what: "voice", expected: "3f9a...c1d2", got: "77b0...e8a4" });
    expect([m.props.title, m.props.iconTone]).toEqual(["A model file failed its check", "red"]);
    expect(m.props.footer.props.children.map((b) => b.props.children)).toEqual(["Open Voices", "Repair"]);
  });

  it("K6 mic blocked and K10 repairing have their buttons", () => {
    expect(modal({ kind: "mic-blocked" }).props.footer.props.children.map((b) => b.props.children)).toEqual(["Upload a file", "Open Windows settings"]);
    const r = modal({ kind: "repairing", model: "Kokoro", done: "205 MB", total: "330 MB", percent: 62, secondsLeft: 20 });
    expect(r.props.title).toBe("Repairing the Kokoro model");
    expect(r.props.footer.props.children.map((b) => b.props.children)).toEqual(["Cancel", "Run in background"]);
  });

  it("renders nothing without a state and maps update-checksum to K4", () => {
    expect(isValidElement(SystemDialog({ state: null, actions }))).toBe(false);
    expect(modal({ kind: "checksum", what: "update" }).props.title).toBe("An update file failed its check");
    expect(systemDialogFor({ code: "update-checksum" })).toEqual({ kind: "checksum", what: "update" });
    expect(systemDialogFor({ code: "no-audio" })).toBeNull();
  });

  it("maps main's events onto the four dialogs with formatted sizes", () => {
    expect(systemDialogFromEvent({ kind: "disk-full", modelId: "c", model: "Chatterbox", needBytes: 2.4e9, freeBytes: 1.1e9, drive: "E:\\" })).toEqual({
      kind: "low-disk",
      model: "Chatterbox",
      need: "2.4 GB",
      free: "1.1 GB",
      drive: "E:\\",
    });
    expect(systemDialogFromEvent({ kind: "model-checksum", modelId: "k", model: "Kokoro", expected: "a", got: null })).toEqual({ kind: "checksum", what: "voice" });
    expect(systemDialogFromEvent({ kind: "mic-blocked" })).toEqual({ kind: "mic-blocked" });
    const p = { kind: "model-repair-progress", modelId: "k", model: "Kokoro", doneBytes: 205e6, totalBytes: 330e6, secondsLeft: 20, state: "running" } as const;
    expect(systemDialogFromEvent(p)).toEqual({ kind: "repairing", model: "Kokoro", done: "205 MB", total: "330 MB", percent: 62, secondsLeft: 20 });
    expect(systemDialogFromEvent({ ...p, state: "done" })).toBeNull();
  });
});
