import { hotkeyFrom, unsupportedKey, usesAdvancedKey } from "./keys";

/** Why a set of keys cannot become a shortcut. The recorder shows the matching line. */
export type Refusal = "unsupported" | "altgr" | "needs-key" | "too-many";

export type Recorded = { ok: true; hotkey: string; advanced: boolean } | { ok: false; refusal: Refusal };

/**
 * What the keys held together mean as a shortcut. `altGraph` is true when the keyboard reported the AltGr state while the keys were down
 * (the browser says so only on layouts where Right Alt is AltGr), because a lone Right Alt there is Ctrl+Alt and types text.
 */
export function interpretKeys(codes: readonly string[], ctx: { altGraph: boolean }): Recorded {
  const keys = [...new Set(codes)];
  if (keys.some(unsupportedKey)) return { ok: false, refusal: "unsupported" };
  if (ctx.altGraph && keys.includes("AltRight") && keys.every((k) => k === "AltRight" || k === "ControlLeft")) return { ok: false, refusal: "altgr" };
  if (keys.length > 3) return { ok: false, refusal: "too-many" };
  const hotkey = hotkeyFrom(keys);
  return hotkey ? { ok: true, hotkey, advanced: usesAdvancedKey(hotkey) } : { ok: false, refusal: "needs-key" };
}
