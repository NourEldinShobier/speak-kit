// The native right-click menu of editable fields and selected text. Spell check stays off, so it has no suggestions.
import { Menu, type BrowserWindow, type ContextMenuParams, type MenuItemConstructorOptions } from "electron";
import { at, type TFn } from "../shared/i18n";
import "../shared/i18n/packs/main";

type Params = Pick<ContextMenuParams, "isEditable" | "selectionText" | "editFlags">;

/** The menu for what was right-clicked; empty when there is nothing to offer. */
export function contextMenuTemplate({ isEditable, selectionText, editFlags: can }: Params, t: TFn): MenuItemConstructorOptions[] {
  const copy: MenuItemConstructorOptions = { role: "copy", label: t("menu.copy"), enabled: can.canCopy };
  if (!isEditable) return selectionText.trim() ? [copy] : [];
  return [
    { role: "undo", label: t("menu.undo"), enabled: can.canUndo },
    { role: "redo", label: t("menu.redo"), enabled: can.canRedo },
    { type: "separator" },
    { role: "cut", label: t("menu.cut"), enabled: can.canCut },
    copy,
    { role: "paste", label: t("menu.paste"), enabled: can.canPaste },
    { type: "separator" },
    { role: "selectAll", label: t("menu.selectAll"), enabled: can.canSelectAll },
  ];
}

export function attachContextMenu(w: BrowserWindow): void {
  w.webContents.on("context-menu", (_e, params) => {
    const template = contextMenuTemplate(params, at);
    if (template.length) Menu.buildFromTemplate(template).popup({ window: w });
  });
}
