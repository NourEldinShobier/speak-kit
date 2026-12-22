import { Banner, Button, Select, SettingRow, SettingsSection, Toggle } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { languageOptions } from "../../../shared/i18n";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { change, changeSystem } from "../../change";
import { UpdateCard } from "../../UpdateCard";
import { WhatsNew } from "../about";
import { MoveToApplications } from "../dictation/MacNotices";
import { PerformanceSection } from "../engines";
import { Advanced } from "./Advanced";
import { rowAttr } from "./focus";
import "./pages.css";

const UPDATE_STATE = { idle: "general.upToDate", available: "general.updateAvailable", manual: "general.updateAvailable", ready: "general.updateReady" } as const;

export function GeneralPage({ s, children }: { s: AppState; children?: React.ReactNode }) {
  const { t } = useT();
  const c = s.config;
  const win = s.platform === "win32";
  const u = s.update.kind;
  const toggle = (row: ReturnType<typeof rowAttr>, label: string, hint: string, checked: boolean, onChange: (v: boolean) => void) => (
    <SettingRow {...row} label={label} description={hint} control={<Toggle aria-label={label} checked={checked} onChange={onChange} />} />
  );
  return (
    <Page title={t("general.title")} lead={t("general.lead")}>
      {(u === "ready" || u === "available" || u === "manual" || u === "error") && (
        <div {...rowAttr("about/updates")} data-testid="update-section">
          <UpdateCard s={s} />
        </div>
      )}
      <MoveToApplications />
      <SettingsSection title={t("general.startup")} className="sk-general-first">
        {toggle(rowAttr("general/launch"), t(win ? "general.launchWin" : "general.launch"), t("general.launchHint"), s.launchAtLogin, (v) => changeSystem({ launchAtLogin: v }))}
        {s.launchNeedsApproval && (
          <Banner tone="warning" role="status">
            {t("general.needsApproval")}{" "}
            <Button onClick={() => void api.openSystemSettings("login-items")}>{t("general.openLoginItems")}</Button>
          </Banner>
        )}
        {toggle(rowAttr("general/tray"), t("general.startTray"), t("general.startTrayHint"), c.startInTray, (v) => change({ startInTray: v }))}
      </SettingsSection>
      <SettingsSection title={t("general.comfort")}>
        <SettingRow
          {...rowAttr("general/language")}
          className="lm-row--control"
          label={t("general.language")}
          description={t("general.languageHint")}
          control={<Select label={t("general.language")} value={c.language} onChange={(v) => change({ language: v as typeof c.language })} options={languageOptions(t(win ? "general.languageWin" : "general.languageSystem"))} />}
        />
        {toggle(rowAttr("general/dnd"), t("general.dnd"), t("general.dndHint"), c.doNotDisturb, (v) => change({ doNotDisturb: v }))}
        {toggle(rowAttr("general/motion"), t("general.reduceMotion"), t("general.reduceMotionHint"), c.reduceMotion, (v) => change({ reduceMotion: v }))}
      </SettingsSection>
      <SettingsSection title={t("general.help")}>
        <SettingRow
          {...rowAttr("general/setup")}
          className="lm-row--control"
          label={t("general.runSetup")}
          description={t("general.runSetupHint")}
          control={<Button onClick={() => change({ setupDone: false, setupSkipped: false, setupStep: 0 })}>{t("general.runSetupButton")}</Button>}
        />
        <SettingRow
          {...rowAttr("about/notes")}
          className="lm-row--control"
          label={t("general.version", { v: s.version })}
          description={u in UPDATE_STATE ? t(UPDATE_STATE[u as keyof typeof UPDATE_STATE]) : undefined}
          control={<WhatsNew s={s} />}
        />
      </SettingsSection>
      <div className="sk-general-fold">
        <Advanced page="general" subtitle={t("general.advancedHint")}>
          <PerformanceSection />
          {children}
        </Advanced>
      </div>
    </Page>
  );
}
