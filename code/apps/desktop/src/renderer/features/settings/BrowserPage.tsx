import { StatusPill } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { InstallExtension } from "../extension";
import { Page } from "../../ui";
import { rowAttr } from "./focus";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

export function BrowserPage({ s }: { s: AppState }) {
  const { t } = useT();
  const connected = !!s.pairing.lastSeenMs;
  const chip = (
    <StatusPill tone={connected ? "green" : "neutral"} role="status" className="sk-pill-dot">
      {t(connected ? "s.browser.connected" : "s.browser.notConnected")}
    </StatusPill>
  );
  return (
    <Page title={t("s.browser.title")} lead={t("s.browser.sub")} action={chip}>
      <div {...rowAttr("browser/token")}>
        <InstallExtension pairing={s.pairing} />
      </div>
    </Page>
  );
}
