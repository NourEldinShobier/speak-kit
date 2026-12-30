/**
 * Dictation in the app window: Settings > Dictation (hotkey, mode, language, speech model, test field), the dictation history,
 * and the two small pages the app opens in hidden or floating windows (the HUD pill and the microphone page, which have
 * their own entry files next to this one). Loaded on demand: the shell imports this module with import().
 */
/** The page stays in its own chunk: other pages import this file for the small helpers below. */
export const loadDictationPage = () => import("./DictationPage");
export { DictationKeyRows } from "./ShortcutsSection";
// What the setup window's dictation step uses: the bridge, the status hook and the HUD pill drawing.
export { dictation, patchDictation, platformName } from "./api";
// What History uses: the shared wording and grouping helpers.
export { clockText, entryLabel, expiryText, focusAfterDelete, groupByDay, historyFooter, LANGUAGE_OPTIONS, RETENTION_OPTIONS, rowApp, timeText, toggled, versionsCapNote } from "./model";
export { useDictation } from "./useDictation";
// What the setup window shares with the Dictation page: the status card, the Mac notices, the permission wording and the level meter.
export { MoveToApplications, SecureInputNote } from "./MacNotices";
export { watchMeter } from "./meter-watch";
export { permissionLabel, stepStatus } from "./permissions-model";
export { StatusCard } from "./StatusCard";
export { usePermissions } from "./usePermissions";
