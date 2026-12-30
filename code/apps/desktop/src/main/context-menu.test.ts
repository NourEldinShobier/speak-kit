import { describe, expect, it, vi } from "vite-plus/test";
import type { EditFlags } from "electron";

vi.mock("electron", () => ({ Menu: {} }));

import { contextMenuTemplate } from "./context-menu";
import { englishT } from "../shared/i18n";

const editFlags = { canUndo: false, canRedo: false, canCut: false, canCopy: true, canPaste: true, canSelectAll: true } as EditFlags;
const items = (isEditable: boolean, selectionText: string) => contextMenuTemplate({ isEditable, selectionText, editFlags }, englishT).filter((i) => i.type !== "separator");

describe("contextMenuTemplate", () => {
  it("offers the six editing commands in a field, enabled by editFlags", () => {
    expect(items(true, "").map((i) => [i.label, i.enabled])).toEqual([
      ["Undo", false],
      ["Redo", false],
      ["Cut", false],
      ["Copy", true],
      ["Paste", true],
      ["Select all", true],
    ]);
  });

  it("offers Copy alone for selected text", () => expect(items(false, "hello").map((i) => i.role)).toEqual(["copy"]));

  it("offers nothing without a field or a selection", () => expect(items(false, " \n")).toEqual([]));
});
