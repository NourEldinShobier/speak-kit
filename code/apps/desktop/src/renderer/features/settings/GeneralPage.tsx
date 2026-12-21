import { Button, Icon, Select, SettingsSection, Toggle } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { languageOptions } from "../../../shared/i18n";
import { useT } from "../../i18n";
import { Page } from "../../ui";
import { change, changeSystem } from "../../change";
import { rowAttr } from "./focus";
import { IconRow } from "./IconRow";

/** Not in the config yet, so no row: Start in the tray, Do not disturb, Reduce motion. */
export function GeneralPage({ s }: { s: AppState }) {
  const { t } = useT();
  const c = s.config;
  return (
    <Page title={t("general.title")} lead={t("general.lead")}>
      <div className="sk-hero" data-testid="settings-hero">
        <span className="sk-hero__tile" aria-hidden="true">
          <Icon name="settings" />
        </span>
        <div>
          <div className="sk-hero__title">
            {t("general.heroTitle")} <span className="sk-pill sk-pill--ok">{t("general.upToDate")}</span>
          </div>
          <div className="sk-hero__sub">{t("general.heroBody", { v: s.version })}</div>
        </div>
      </div>
      <SettingsSection title={t("general.startup")}>
        <IconRow
          {...rowAttr("general/launch")}
          icon="settings"
          tint="blue"
          label={t("general.launch")}
          description={t("general.launchHint")}
          control={<Toggle aria-label={t("general.launch")} checked={s.launchAtLogin} onChange={(v) => changeSystem({ launchAtLogin: v })} />}
        />
      </SettingsSection>
      <SettingsSection title={t("general.preferences")}>
        <IconRow
          {...rowAttr("general/language")}
          icon="world"
          tint="blue"
          label={t("general.language")}
          description={t("general.languageHint")}
          control={<Select label={t("general.language")} value={c.language} onChange={(v) => change({ language: v as typeof c.language })} options={languageOptions(t("general.languageSystem"))} />}
        />
      </SettingsSection>
      <SettingsSection title={t("general.setup")}>
        <IconRow
          {...rowAttr("general/setup")}
          icon="sparkles"
          tint="blue"
          label={t("general.runSetup")}
          description={t("general.runSetupHint")}
          control={<Button onClick={() => change({ setupDone: false, setupSkipped: false, setupStep: 0 })}>{t("general.runSetupButton")}</Button>}
        />
      </SettingsSection>
    </Page>
  );
}
