import { Banner, Button, Icon, Select, SettingsSection, Toggle } from "@speakkit/ui";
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

/** The hero pill follows the real update state; while checking, restarting or after an error it says nothing. */
function updatePill(s: AppState, t: ReturnType<typeof useT>["t"]): { text: string; cls: string } | null {
  switch (s.update.kind) {
    case "idle":
      return { text: t("general.upToDate"), cls: "sk-pill--ok" };
    case "available":
    case "downloading":
    case "manual":
      return { text: t("general.updateAvailable"), cls: "sk-pill--info" };
    case "ready":
      return { text: t("general.updateReady"), cls: "sk-pill--info" };
    default:
      return null;
  }
}

export function GeneralPage({ s, children }: { s: AppState; children?: React.ReactNode }) {
  const { t } = useT();
  const pill = updatePill(s, t);
  const c = s.config;
  return (
    <Page title={t("general.title")} lead={t("general.lead")}>
      <div className="sk-hero" data-testid="settings-hero">
        <span className="sk-hero__tile" aria-hidden="true">
          <Icon name="settings" />
        </span>
        <div>
          <div className="sk-hero__title">
            {t("general.heroTitle")} {pill ? <span className={`sk-pill ${pill.cls}`}>{pill.text}</span> : null}
          </div>
          <div className="sk-hero__sub">{t("general.heroBody", { v: s.version })}</div>
        </div>
      </div>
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
