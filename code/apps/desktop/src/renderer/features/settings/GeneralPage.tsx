import { Banner, Button, Select, SettingRow, SettingsSection, Toggle } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { languageOptions } from "../../../shared/i18n";
import "../../../shared/i18n/packs/settings";
import { isMac } from "../../../shared/platform";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { change, changeSystem } from "../../change";
import { UpdateCard } from "../../UpdateCard";
import { WhatsNew } from "../about";
import { MoveToApplications } from "../dictation";
import { PerformanceSection } from "../engines";
import { Advanced } from "./Advanced";
import { rowAttr } from "./focus";
import "./pages.css";

/** The update in one line under the version, so its state shows without opening Advanced. Ready and failed updates have a card at the top of the page instead. */
export function updateLine(s: AppState, t: ReturnType<typeof useT>["t"]): string | undefined {
  const u = s.update;
  switch (u.kind) {
    case "idle":
      return t("general.upToDate");
    case "available":
    case "manual":
      return t("general.updateAvailable");
    case "checking":
      return t("update.checking");
    case "downloading":
      return t("update.downloading", { version: u.version, percent: u.percent });
    case "restarting":
      return t("update.restarting", { version: u.version });
    case "unsupported":
      return t(isMac(s.platform) ? "update.unsupportedMac" : "update.unsupported");
    default:
      return undefined;
  }
}

type ToggleRowProps = { row: ReturnType<typeof rowAttr>; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void };

function ToggleRow({ row, label, hint, checked, onChange }: ToggleRowProps) {
  return <SettingRow {...row} label={label} description={hint} control={<Toggle aria-label={label} checked={checked} onChange={onChange} />} />;
}

function Startup({ s }: { s: AppState }) {
  const { t } = useT();
  const c = s.config;
  const win = s.platform === "win32";
  return (
    <SettingsSection title={t("general.startup")} className="sk-general-first">
      <ToggleRow
        row={rowAttr("general/launch")}
        label={t(win ? "general.launchWin" : "general.launch")}
        hint={t("general.launchHint")}
        checked={s.launchAtLogin}
        onChange={(v) => changeSystem({ launchAtLogin: v })}
      />
      {s.launchNeedsApproval && (
        <Banner tone="warning" role="status">
          {t("general.needsApproval")} <Button onClick={() => void api.openSystemSettings("login-items")}>{t("general.openLoginItems")}</Button>
        </Banner>
      )}
      <ToggleRow row={rowAttr("general/tray")} label={t("general.startTray")} hint={t("general.startTrayHint")} checked={c.startInTray} onChange={(v) => change({ startInTray: v })} />
    </SettingsSection>
  );
}

function Help({ s }: { s: AppState }) {
  const { t } = useT();
  return (
    <SettingsSection title={t("general.help")}>
      <SettingRow
        {...rowAttr("general/setup")}
        className="lm-row--control"
        label={t("general.runSetup")}
        description={t("general.runSetupHint")}
        control={<Button onClick={() => change({ setupDone: false, setupSkipped: false, setupStep: 0 })}>{t("general.runSetupButton")}</Button>}
      />
      <SettingRow {...rowAttr("about/notes")} className="lm-row--control" label={t("general.version", { v: s.version })} description={updateLine(s, t)} control={<WhatsNew s={s} />} />
    </SettingsSection>
  );
}

export function GeneralPage({ s, children }: { s: AppState; children?: React.ReactNode }) {
  const { t } = useT();
  const c = s.config;
  const win = s.platform === "win32";
  const u = s.update.kind;
  return (
    <Page title={t("general.title")} lead={t("general.lead")}>
      {(u === "ready" || u === "available" || u === "manual" || u === "error") && (
        <div {...rowAttr("about/updates")} data-testid="update-section">
          <UpdateCard s={s} />
        </div>
      )}
      <MoveToApplications />
      <Startup s={s} />
      <SettingsSection title={t("general.comfort")}>
        <SettingRow
          {...rowAttr("general/language")}
          className="lm-row--control"
          label={t("general.language")}
          description={t("general.languageHint")}
          control={
            <Select
              label={t("general.language")}
              value={c.language}
              onChange={(v) => change({ language: v as typeof c.language })}
              options={languageOptions(t(win ? "general.languageWin" : "general.languageSystem"))}
            />
          }
        />
        <ToggleRow row={rowAttr("general/dnd")} label={t("general.dnd")} hint={t("general.dndHint")} checked={c.doNotDisturb} onChange={(v) => change({ doNotDisturb: v })} />
        <ToggleRow row={rowAttr("general/motion")} label={t("general.reduceMotion")} hint={t("general.reduceMotionHint")} checked={c.reduceMotion} onChange={(v) => change({ reduceMotion: v })} />
      </SettingsSection>
      <Help s={s} />
      <div className="sk-general-fold">
        <Advanced page="general" subtitle={t("general.advancedHint")}>
          <PerformanceSection />
          {children}
        </Advanced>
      </div>
    </Page>
  );
}
