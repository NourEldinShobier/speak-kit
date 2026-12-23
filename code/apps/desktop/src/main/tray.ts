import { Menu, Tray, type MenuItemConstructorOptions, type Rectangle } from "electron";
import { trayIconState, trayIconVariant, trayMenuModel, trayTooltipFor, type TrayAction, type TrayContext, type TrayItem } from "../shared/tray";
import { trayIcon } from "./icon";
import { shownName } from "./renderer-page";

type TrayHandlers = Record<TrayAction, () => void>;

type MenuModel = TrayItem[];

interface TemplateArgs {
  items: MenuModel;
  run: TrayHandlers;
  mac: boolean;
}

function menuTemplate({ items, run, mac }: TemplateArgs): MenuItemConstructorOptions[] {
  return items.map((i): MenuItemConstructorOptions => {
    if (i.type === "separator") return { type: "separator" };
    if (i.type === "submenu") return { label: i.label, submenu: menuTemplate({ items: i.items, run, mac }) };
    return {
      label: i.label,
      enabled: i.enabled,
      ...(i.checked !== undefined ? { type: "checkbox" as const, checked: i.checked } : {}),
      ...(i.hint ? { accelerator: i.hint.replace("Ctrl", mac ? "Control" : "CommandOrControl"), registerAccelerator: false } : {}),
      click: () => run[i.action](),
    };
  });
}

function nativeTray(onClick: (bounds: Rectangle) => void, mac: boolean, menu: () => Menu | null): Tray | null {
  try {
    const t = new Tray(trayIcon("asleep"));
    t.on("click", (_e, bounds) => onClick(bounds));
    // macOS opens a context menu on the normal click, which would hide the window: show it on right click only.
    if (mac) t.on("right-click", () => menu() && t.popUpContextMenu(menu()!));
    return t;
  } catch {
    return null;
  }
}

/**
 * The tray icon, its short native menu (right click) and `onClick` (left click: the tray panel; the main window when none is given). Icon, tooltip and menu are rebuilt
 * only when what they show has changed.
 */
export function createTray(context: () => TrayContext, run: TrayHandlers, onClick: (bounds: Rectangle) => void = () => run.open()) {
  const mac = process.platform === "darwin";
  let menu: Menu | null = null;
  let [shown, summary] = ["", ""];
  /** The system may refuse to create the icon (no notification area, a broken shell): the app goes on without it and says so through `failed`. */
  let tray = nativeTray(onClick, mac, () => menu);
  const failed = tray === null;
  const refresh = () => {
    if (!tray) return;
    const c = context();
    const [icon, dark] = [trayIconState(c), trayIconVariant(c) === "dark"];
    const tip = trayTooltipFor(c);
    const items = trayMenuModel(c);
    // The tooltip carries a running time while a meeting records: it changes alone, so an open menu is not replaced every second.
    if (summary !== `${icon}|${tip}`) {
      summary = `${icon}|${tip}`;
      tray.setToolTip(shownName(tip));
    }
    const key = JSON.stringify([icon, dark, items]);
    if (key === shown) return;
    shown = key;
    tray.setImage(trayIcon(icon, dark));
    const template = menuTemplate({ items, run, mac });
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
