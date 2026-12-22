import { useEffect, useState } from "react";
import { Banner, Button, Icon, SettingsSection, StatusPill } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { NETWORK_HOSTS, WHEN_LABEL } from "../../../shared/settings/network";
import { MIC_ACCESS_KEY, type MicAccess } from "../../../shared/settings/permissions";
import "../../../shared/i18n/packs/speech";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { Advanced } from "./Advanced";
import { rowAttr } from "./focus";
import { IconRow } from "./IconRow";
import { StorageFolder, StorageSection } from "./StoragePage";

/** The operating system's microphone answer, asked again when the window comes back to the front (the user may have changed it there). */
function useMic(): MicAccess | null {
  const [mic, setMic] = useState<MicAccess | null>(null);
  useEffect(() => {
    let live = true;
    const ask = () =>
      api.micAccess().then(
        (m) => live && setMic(m),
        () => live && setMic("unknown"),
      );
    void ask();
    window.addEventListener("focus", ask);
    return () => {
      live = false;
      window.removeEventListener("focus", ask);
    };
  }, []);
  return mic;
}

export function NetworkTable() {
  const { t } = useT();
  return (
    <table className="sk-hosts" data-testid="network-table">
      <thead>
        <tr>
          <th scope="col">{t("privacy.address")}</th>
          <th scope="col">{t("privacy.why")}</th>
          <th scope="col">{t("privacy.when")}</th>
        </tr>
      </thead>
      <tbody>
        {NETWORK_HOSTS.map((h) => (
          <tr key={h.host}>
            <th scope="row">{h.host}</th>
            <td>{h.why}</td>
            <td>{WHEN_LABEL[h.when]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PrivacyPage({ s }: { s: AppState }) {
  const { t } = useT();
  const mic = useMic();
  const blocked = mic === "denied" || mic === "restricted";
  return (
    <Page title={t("privacy.title")} lead={t("privacy.lead")}>
      <div className="sk-hero sk-hero--green">
        <span className="sk-hero__tile" aria-hidden="true">
          <Icon name="shield-check" />
        </span>
        <div>
          <div className="sk-hero__title">
            {t("s.privacy.hero")}
            <StatusPill tone="green">{t("s.privacy.offline")}</StatusPill>
          </div>
          <div className="sk-hero__sub">{t("s.privacy.heroBody")}</div>
        </div>
      </div>
      <SettingsSection title={t("privacy.permissions")}>
        <IconRow
          {...rowAttr("privacy/microphone")}
          icon="microphone"
          tint="green"
          label={t("privacy.mic")}
          description={t("privacy.micHint")}
          control={
            <div className="sk-row-actions">
              <StatusPill tone={mic === "granted" ? "green" : "orange"}>
                <span data-testid="mic-status">{mic ? t(MIC_ACCESS_KEY[mic]) : t("privacy.checking")}</span>
              </StatusPill>
              <Button onClick={() => api.openSystemSettings("microphone")}>{t(s.platform === "darwin" ? "privacy.openMac" : "privacy.openWin")}</Button>
            </div>
          }
        />
      </SettingsSection>
      {blocked && (
        <Banner tone="warning" title={t("privacy.blockedTitle")}>
          {t("privacy.blockedBody")}
        </Banner>
      )}
      <StorageSection />
      <Advanced page="privacy" title={t("s.privacy.details")} subtitle={t("s.privacy.detailsHint")}>
        <SettingsSection title={t("privacy.network")} description={t("privacy.networkHint")}>
          <div {...rowAttr("privacy/network")} className="sk-pad">
            <NetworkTable />
          </div>
        </SettingsSection>
        <StorageFolder />
      </Advanced>
    </Page>
  );
}
