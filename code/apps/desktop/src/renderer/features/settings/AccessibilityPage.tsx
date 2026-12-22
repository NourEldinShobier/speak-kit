import { Kbd, SettingRow, SettingsSection } from "@speakkit/ui";
import { KEYBOARD_MAP } from "../../../shared/settings/behaviour";
import { rowAttr } from "./focus";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

/** The keyboard help at the end of Settings > Shortcuts. */
export function KeyboardMap() {
  const { t, label } = useT();
  return (
    <>
      <SettingsSection title={t("s.a11y.map")} description={t("s.a11y.mapLead")}>
        <div {...rowAttr("accessibility/keys")}>
          {KEYBOARD_MAP.map((k, i) => (
            <SettingRow key={k.keys} label={label(`s.a11y.does.${i}`, k.does)} control={<Kbd>{label(`s.a11y.keys.${i}`, k.keys)}</Kbd>} />
          ))}
        </div>
      </SettingsSection>
      <p className="sk-note">{t("s.a11y.note")}</p>
    </>
  );
}
