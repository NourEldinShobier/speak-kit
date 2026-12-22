import { Banner, Button, Select, SettingRow, SettingsSection, Toggle } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { languageOptions } from "../../../shared/i18n";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { change, changeSystem } from "../../change";
import { MoveToApplications } from "../dictation/MacNotices";
import { PerformanceSection } from "../engines";
import { Advanced } from "./Advanced";
import { rowAttr } from "./focus";
import { IconRow } from "./IconRow";

export function GeneralPage({ s, children }: { s: AppState; children?: React.ReactNode }) {
  const { t } = useT();
  const c = s.config;
  return (
    <Page title={t("general.title")} lead={t("general.lead")}>
      <MoveToApplications />
      <SettingsSection title={t("general.startup")}>
        <IconRow
          {...rowAttr("general/launch")}
          icon="settings"
          tint="blue"
          label={t("general.launch")}
          description={t("general.launchHint")}
          control={<Toggle aria-label={t("general.launch")} checked={s.launchAtLogin} onChange={(v) => changeSystem({ launchAtLogin: v })} />}
        />
        {s.launchNeedsApproval && (
          <Banner tone="warning" role="status">
            {t("general.needsApproval")}{" "}
            <Button onClick={() => void api.openSystemSettings("login-items")}>{t("general.openLoginItems")}</Button>
          </Banner>
        )}
        <IconRow
          {...rowAttr("general/tray")}
          icon="app-window"
          tint="purple"
          label={t("general.startTray")}
          description={t("general.startTrayHint")}
          control={<Toggle aria-label={t("general.startTray")} checked={c.startInTray} onChange={(v) => change({ startInTray: v })} />}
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
        <IconRow
          {...rowAttr("general/dnd")}
          icon="shield"
          tint="amber"
          label={t("general.dnd")}
          description={t("general.dndHint")}
          control={<Toggle aria-label={t("general.dnd")} checked={c.doNotDisturb} onChange={(v) => change({ doNotDisturb: v })} />}
        />
        <IconRow
          {...rowAttr("general/motion")}
          icon="loader-2"
          tint="grey"
          label={t("general.reduceMotion")}
          description={t("general.reduceMotionHint")}
          control={<Toggle aria-label={t("general.reduceMotion")} checked={c.reduceMotion} onChange={(v) => change({ reduceMotion: v })} />}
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
        <SettingRow className="lm-row--control" label={t("general.heroBody", { v: s.version })} description={s.update.kind === "idle" ? t("general.upToDate") : ""} />
      </SettingsSection>
      <SettingsSection title={t("general.more")}>
        <Advanced page="general" title={t("general.engines")} subtitle={t("general.enginesHint")}>
          <PerformanceSection />
        </Advanced>
      </SettingsSection>
      {children}
    </Page>
  );
}
