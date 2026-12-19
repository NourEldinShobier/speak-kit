import { Menu, Tray, type MenuItemConstructorOptions } from "electron";
import { trayIconState, trayIconVariant, trayMenuModel, trayTooltipFor, type TrayAction, type TrayContext, type TrayItem } from "../shared/tray";
import { trayIcon } from "./icon";
import { shownName } from "./renderer-page";

type TrayHandlers = Record<TrayAction, () => void>;

type MenuModel = TrayItem[];
type ModelRows = Extract<MenuModel[number], { type: "models" }>["rows"];

const submenuOf = (rows: ModelRows, run: TrayHandlers, switchTo: (id: string) => void): MenuItemConstructorOptions[] =>
  rows.map((r): MenuItemConstructorOptions => {
    if (r.type === "header") return { label: r.label, enabled: false };
    if (r.type === "model") return { label: r.label, type: "radio", checked: r.checked, enabled: r.enabled, click: () => switchTo(r.id) };
    return { label: r.label, click: () => run[r.action]() };
  });

interface TemplateArgs {
  items: MenuModel;
  run: TrayHandlers;
  mac: boolean;
  switchTo: (id: string) => void;
}

function menuTemplate({ items, run, mac, switchTo }: TemplateArgs): MenuItemConstructorOptions[] {
  return items.map((i): MenuItemConstructorOptions => {
    if (i.type === "separator") return { type: "separator" };
    if (i.type === "submenu") return { label: i.label, submenu: menuTemplate({ items: i.items, run, mac, switchTo }) };
    if (i.type === "models") return { label: i.label, submenu: submenuOf(i.rows, run, switchTo) };
    return {
      label: i.label,
      enabled: i.enabled,
      ...(i.checked !== undefined ? { type: "checkbox" as const, checked: i.checked } : {}),
      ...(i.hint ? { accelerator: i.hint.replace("Ctrl", mac ? "Control" : "CommandOrControl"), registerAccelerator: false } : {}),
      click: () => run[i.action](),
    };
  });
}

function nativeTray(run: TrayHandlers, mac: boolean, menu: () => Menu | null): Tray | null {
  try {
    const t = new Tray(trayIcon("asleep"));
    t.on("click", () => run.open());
    // macOS opens a context menu on the normal click, which would hide the window: show it on right click only.
    if (mac) t.on("right-click", () => menu() && t.popUpContextMenu(menu()!));
    return t;
  } catch {
    return null;
  }
}

/**
 * The tray icon, its short native menu (right click) and the main window (left click). Icon, tooltip and menu are rebuilt
 * only when what they show has changed.
 */
export function createTray(context: () => TrayContext, run: TrayHandlers, switchTo: (id: string) => void = () => {}) {
  const mac = process.platform === "darwin";
  let menu: Menu | null = null;
  let [shown, summary] = ["", ""];
  /** The system may refuse to create the icon (no notification area, a broken shell): the app goes on without it and says so through `failed`. */
  let tray = nativeTray(run, mac, () => menu);
  const failed = tray === null;
  const refresh = () => {
    if (!tray) return;
    const c = context();
    const [icon, dark] = [trayIconState(c), trayIconVariant(c) === "dark"];
    const tip = trayTooltipFor(c);
    const items = trayMenuModel(c);
    const key = JSON.stringify([icon, dark, tip, items]);
    if (key === shown) return;
    shown = key;
    summary = `${icon}|${tip}`;
    tray.setImage(trayIcon(icon, dark));
    tray.setToolTip(shownName(tip));
    const template = menuTemplate({ items, run, mac, switchTo });
    menu = Menu.buildFromTemplate(template);
    if (!mac) tray.setContextMenu(menu);
  };
  refresh();
  return {
    refresh,
    /** The system could not create the icon: nothing can reopen a hidden window. */
    failed: () => failed,
    /** For tests: the native menu cannot be clicked from Playwright. */
    items: () => menu?.items ?? [],
    summary: () => summary,
    dispose: () => {
      tray?.destroy();
      tray = null;
    },
  };
}
