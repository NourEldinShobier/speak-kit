import { Kbd, SettingRow, SettingsSection } from "@speakkit/ui";
import { KEYBOARD_MAP } from "../../../shared/settings/behaviour";
import { rowAttr } from "./focus";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

/** One cap per key: "Alt+Left, Alt+Right" is two groups of two. */
const Caps = ({ text }: { text: string }) => (
  <span className="sk-caps">
    {text.split(/[,،]\s*/).map((group) => (
      <span key={group} className="sk-keys" dir={/[\u0600-\u06ff]/.test(group) ? "rtl" : "ltr"}>
        {group.split("+").map((k) => (
          <Kbd key={k}>{k}</Kbd>
        ))}
      </span>
    ))}
  </span>
);

/** The keyboard help at the end of Settings > Shortcuts. */
export function KeyboardMap() {
  const { t, label } = useT();
  return (
    <SettingsSection title={t("s.keys.inside")}>
      <div {...rowAttr("accessibility/keys")}>
        {KEYBOARD_MAP.map((k, i) => (
          <SettingRow key={k.keys} label={label(`s.a11y.does.${i}`, k.does)} control={<Caps text={label(`s.a11y.keys.${i}`, k.keys)} />} />
        ))}
      </div>
    </SettingsSection>
  );
}
