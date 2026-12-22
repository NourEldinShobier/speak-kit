import { useEffect } from "react";
import { Select, SettingRow } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { languageName } from "../../speech-text";
import { WritingStyleRow } from "../app-styles";
import { dictation, patchDictation, platformName } from "./api";
import { AUTO, micOptions } from "./AudioCards";
import { HotkeyRecorder } from "./HotkeyRecorder";
import { LANGUAGE_OPTIONS, languageNote } from "./model";

const HINT = { hold: "dp.hintHold", "hold-only": "dp.hintHoldOnly", toggle: "dp.hintToggle", "double-tap": "dp.hintDouble", "tap-or-hold": "dp.hintTapHold" } as const;

/** Shortcut, Microphone, Language, Writing style: the settings people change. */
export function MainRows({ s }: { s: DictationStatus }) {
  const { t, locale } = useT();
  const c = s.settings;
  const model = s.models.find((m) => m.selected);
  const languages = LANGUAGE_OPTIONS.filter((l) => l.value === "auto" || l.value === "keyboard" || !model || model.languages.includes(l.value)).map((l) =>
    locale === "en" ? l : { value: l.value, label: l.value === "auto" ? t("dp.automatic") : languageName(l.value) },
  );
  useEffect(() => {
    void dictation.micDevices();
  }, [s.enabled]);
  return (
    <div className="lm-card dp-rows">
      <SettingRow
        className="lm-row--control"
        label={t("dp.shortcut")}
        description={t(HINT[c.mode])}
        control={<HotkeyRecorder slot="dictation" label={t("dp.shortcut")} value={c.hotkey} restore="ControlRight" status={s} save={(hotkey) => patchDictation({ hotkey })} />}
      />
      <SettingRow
        className="lm-row--control"
        label={t("dp.mic")}
        description={t(platformName() === "win32" ? "dp.micWindows" : "dp.micAuto")}
        control={<Select label={t("dp.mic")} value={c.microphone || AUTO} onChange={(m) => void patchDictation({ microphone: m === AUTO ? "" : m })} options={micOptions(s.devices, c.microphone)} />}
      />
      <SettingRow
        className="lm-row--control"
        label={t("dp.language")}
        description={t(languageNote(c.language))}
        control={<Select label={t("dp.language")} value={c.language} onChange={(language) => void patchDictation({ language: language as typeof c.language })} options={languages} />}
      />
      <WritingStyleRow s={s} />
    </div>
  );
}
