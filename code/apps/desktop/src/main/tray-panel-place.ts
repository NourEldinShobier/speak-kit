import type { Rectangle } from "electron";

/** Where the panel opens: centred over the tray icon, on the side of the icon that faces the middle of the screen, kept inside the work area. */
export function placePanel(tray: Rectangle, size: { width: number; height: number }, area: Rectangle): Rectangle {
  const above = tray.y + tray.height / 2 > area.y + area.height / 2;
  const x = Math.round(tray.x + tray.width / 2 - size.width / 2);
  const y = above ? tray.y - size.height : tray.y + tray.height;
  return {
    ...size,
    x: Math.max(area.x, Math.min(x, area.x + area.width - size.width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - size.height)),
  };
}
