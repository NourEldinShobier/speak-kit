/** The one place that says how each desktop OS words things. Language packs use the placeholders in `platformVars`; UI code asks `isMac`/`platformOf`. Pure, shared by main and renderer. */
export type DesktopPlatform = "win32" | "darwin";

/** Anything that is not macOS is treated as Windows (the only other platform the app ships on). */
export const platformOf = (p: string | undefined): DesktopPlatform => (p === "darwin" ? "darwin" : "win32");
export const isMac = (p: string | undefined): boolean => p === "darwin";

/** Placeholders for pack text: {os} OS name, {ctrl}/{alt} the modifier keys as that OS labels them, {cmd} the key for app shortcuts (Ctrl on Windows, Cmd on macOS). German Windows says Strg. */
export function platformVars(platform: string | undefined, locale = "en"): Readonly<Record<"os" | "ctrl" | "alt" | "cmd", string>> {
  if (isMac(platform)) return { os: "macOS", ctrl: "Control", alt: "Option", cmd: "Cmd" };
  const ctrl = locale === "de" ? "Strg" : "Ctrl";
  return { os: "Windows", ctrl, alt: "Alt", cmd: ctrl };
}

/** The process's own platform; a renderer without `process` sets it with `setPlatform`. */
let current: DesktopPlatform = platformOf(typeof process === "undefined" ? undefined : process.platform);
export const setPlatform = (p: string | undefined): void => void (current = platformOf(p));
export const currentPlatform = (): DesktopPlatform => current;
