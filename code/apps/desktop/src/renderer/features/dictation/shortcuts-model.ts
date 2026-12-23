import { type Shortcuts, type Slot } from "../../../shared/dictation/conflicts";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { DEFAULT_HOTKEY, DEFAULT_PASTE_LAST, hotkeyText } from "../../../shared/dictation/keys";
import type { DictationConfig } from "../../../shared/dictation/settings";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";

type Mode = DictationConfig["mode"];

/** The label is read at render time, in the language in use. */
const option = <V extends string>(value: V, key: Parameters<typeof at>[0]): { value: V; label: string } => ({
  value,
  get label() {
    return at(key);
  },
});

export const MODE_OPTIONS: { value: Mode; label: string }[] = [
  option("hold", "sct.holdOrDouble"),
  option("hold-only", "sct.hold"),
  option("toggle", "sct.tap"),
  option("double-tap", "sct.double"),
  option("tap-or-hold", "sct.tapOrHold"),
];

export const MOUSE_MODE_OPTIONS: { value: DictationConfig["mouseMode"]; label: string }[] = [option("toggle", "sct.mouseToggle"), option("hold", "sct.mouseHold")];

/** The line under the page title, for the mode in use. */
export const shortcutLead: Record<Mode, string> = {
  get hold() {
    return at("x.leadHold");
  },
  get "hold-only"() {
    return at("x.leadHold");
  },
  get toggle() {
    return at("x.leadToggle");
  },
  get "double-tap"() {
    return at("x.leadDouble");
  },
  get "tap-or-hold"() {
    return at("x.leadTapHold");
  },
};

export const isDefault = (slot: "dictation" | "pasteLast", value: string): boolean => value === (slot === "dictation" ? DEFAULT_HOTKEY : DEFAULT_PASTE_LAST);

/** Every shortcut the recorder must keep apart, from the status. */
export function allShortcuts(s: DictationStatus): Shortcuts {
  const c = s.settings;
  return { dictation: c.hotkey, pasteLast: c.pasteLastHotkey, learn: c.learnHotkey, cancel: c.cancelKey, second: c.secondLanguageHotkey, ...s.readerShortcuts };
}

export const conflictText = (hotkey: string, other: Slot): string => at("sct.conflict", { keys: hotkeyText(hotkey), name: at(`sct.slot.${other}`) });

export const resetNoticeText = {
  get clash() {
    return at("sct.clash");
  },
};
