import { app, nativeImage } from "electron";
import log from "electron-log/main";
import type { TrayState } from "../shared/engine-view";
import { DEV_APP_ICON_PNG, DEV_TRAY_ICON_DARK_PNG, DEV_TRAY_ICON_PNG } from "./dev-icon-data";
import { APP_ICON_PNG, TRAY_ICON_DARK_PNG, TRAY_ICON_PNG, TRAY_MAC_PNG } from "./icon-data";

let dev = false;
/** The dev app (`pnpm dev`) wears the amber DEV badge. A shipped build drops the badged images with the rest of the test code. */
export const enableDevIcons = (): void => {
  if (!__TEST_CODE__) return;
  dev = true;
  // Belt and braces: whatever creates a window, the dev app never shows Electron's default icon.
  app.on("browser-window-created", (_e, w) => w.setIcon(appIcon()));
};

const decode = (b64: string) => nativeImage.createFromBuffer(Buffer.from(b64, "base64"));
let warned = false;
/** A badged dev image that fails to decode gives way to the normal one, so no window or tray icon is ever empty. */
function devOr(devB64: string, normalB64: string, make: (b64: string) => Electron.NativeImage = decode): Electron.NativeImage {
  if (__TEST_CODE__ && dev) {
    const img = make(devB64);
    if (!img.isEmpty()) return img;
    if (!warned) {
      warned = true;
      log.warn("evt icon.dev-fallback");
    }
  }
  return make(normalB64);
}

/** The icon of every window and notification (dev: badged). */
export const appIcon = () => devOr(DEV_APP_ICON_PNG, APP_ICON_PNG);

const cache = new Map<string, Electron.NativeImage>();
/** One small image per tray state, built on first use. With dark set it is the Windows variant for a dark taskbar (the macOS images are templates the menu bar tints itself). On macOS the 36 px menu-bar variants (2x); normal and asleep are template images that the menu bar tints. */
export function trayIcon(state: TrayState = "normal", dark = false): Electron.NativeImage {
  const key = `${state}${dark ? ":dark" : ""}`;
  let img = cache.get(key);
  if (!img) {
    if (process.platform === "darwin") {
      img = nativeImage.createFromBuffer(Buffer.from(TRAY_MAC_PNG[state], "base64"), { scaleFactor: 2 });
      img.setTemplateImage(state === "normal" || state === "asleep");
    } else {
      const [normal, badged] = dark ? [TRAY_ICON_DARK_PNG, DEV_TRAY_ICON_DARK_PNG] : [TRAY_ICON_PNG, DEV_TRAY_ICON_PNG];
      img = devOr(badged[state], normal[state]);
    }
    cache.set(key, img);
  }
  return img;
}
