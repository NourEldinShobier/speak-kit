/**
 * Dictation in the app window: Settings > Dictation (hotkey, mode, language, speech model, test field), the dictation history,
 * and the two small pages the app opens in hidden or floating windows (the HUD pill and the microphone page, which have
 * their own entry files next to this one). Loaded on demand: the shell imports this module with import().
 */
export { DictationPage } from "./DictationPage";
export { DictationKeyRows } from "./ShortcutsSection";
// What the setup window's dictation step uses: the bridge, the status hook and the HUD pill drawing.
export { dictation, patchDictation, platformName } from "./api";
// What History uses: the shared wording and grouping helpers.
export { clockText, entryLabel, expiryText, focusAfterDelete, groupByDay, historyFooter, historyLead, LANGUAGE_OPTIONS, RETENTION_OPTIONS, rowApp, timeText, toggled, versionsCapNote } from "./model";
export { useDictation } from "./useDictation";
