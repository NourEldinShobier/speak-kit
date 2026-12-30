import { useEffect, useState } from "react";
import { Banner, Button, Icon, StatusPill } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { NETWORK_HOSTS, WHEN_LABEL } from "../../../shared/settings/network";
import { MIC_ACCESS_KEY, type MicAccess } from "../../../shared/settings/permissions";
import "../../../shared/i18n/packs/speech";
import "../../../shared/i18n/packs/settings";
import "../../../shared/i18n/packs/tidying";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { SERVICE_NAMES, useProviders } from "../tidying";
import "./pages.css";
import { isAdvancedRow, peekRow, rowAttr, subscribeRow } from "./focus";
import { IconRow } from "./IconRow";
import { StorageSection } from "./StoragePage";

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

/** The row that opens the list of every address; a search result for it opens it too. */
function NetworkRow({ summary }: { summary: string }) {
  const { t } = useT();
  const asked = () => isAdvancedRow("privacy", peekRow());
  const [open, setOpen] = useState(asked);
  useEffect(() => subscribeRow(() => isAdvancedRow("privacy", peekRow()) && setOpen(true)), []);
  return (
    <div {...rowAttr("privacy/network")}>
      <button type="button" className="lm-row lm-row--icon sk-net" aria-expanded={open} aria-controls="network-list" onClick={() => setOpen((o) => !o)}>
        <span className="sk-tile sk-tile--grey" aria-hidden="true">
          <Icon name="world" />
        </span>
        <span className="lm-row__text">
          <span className="lm-row__label">{t("s.privacy.net")}</span>
          <span className="lm-row__desc">{summary}</span>
        </span>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
      </button>
      <div id="network-list" hidden={!open} className="sk-net__body">
        <p>{t("privacy.networkHint")}</p>
        <ul data-testid="network-table">
          {NETWORK_HOSTS.map((h) => (
            <li key={h.host}>
              <b dir="ltr">{h.host}</b>
              <span>
                {h.why} {WHEN_LABEL[h.when]}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function privacyLine(t: ReturnType<typeof useT>["t"], service: string | null, notes: boolean) {
  if (notes) return service ? t("s.privacy.onlineNotes", { service }) : t("s.privacy.notes");
  return service ? t("s.privacy.online", { service }) : t("s.privacy.local");
}

interface CardProps {
  s: AppState;
  mic: ReturnType<typeof useMic>;
  speaks: string | null;
  service: string | null;
}

function PrivacyCard({ s, mic, speaks, service }: CardProps) {
  const { t } = useT();
  const online = [...new Set([speaks, service].filter((x): x is NonNullable<typeof x> => !!x))];
  return (
    <div className="lm-card sk-privacy-card">
      <IconRow
        {...rowAttr("privacy/microphone")}
        icon="microphone"
        tint="grey"
        label={t("privacy.mic")}
        description={t("privacy.micHint")}
        control={
          <div className="sk-row-actions">
            <StatusPill tone={mic === "granted" ? "green" : "orange"}>
              <span data-testid="mic-status">{mic ? t(MIC_ACCESS_KEY[mic]) : t("privacy.checking")}</span>
            </StatusPill>
            {mic !== "granted" && <Button onClick={() => api.openSystemSettings("microphone")}>{t(s.platform === "darwin" ? "privacy.openMac" : "privacy.openWin")}</Button>}
          </div>
        }
      />
      {speaks && <IconRow icon="message" tint="grey" label={t("tidy.privacyRow")} description={t("tidy.privacyRowHint", { service: speaks })} control={null} />}
      <IconRow
        {...rowAttr("privacy/tidying")}
        icon="sparkles"
        tint="grey"
        label={t("s.privacy.tidy")}
        description={service ? t("s.privacy.tidyOnline", { service }) : t(speaks ? "tidy.privacyLocal" : "s.privacy.tidyLocal")}
        control={null}
      />
      <NetworkRow summary={online.length ? t("s.privacy.netOnline", { service: online.join(", ") }) : t("s.privacy.netLocal")} />
    </div>
  );
}

export function PrivacyPage({ s, onOpenMeetings }: { s: AppState; onOpenMeetings(): void }) {
  const { t } = useT();
  const mic = useMic();
  const { list } = useProviders();
  const service = list && list.writer !== "local" ? SERVICE_NAMES[list.writer] : null;
  const notes = s.config.transcripts.notes;
  const blocked = mic === "denied" || mic === "restricted";
  const speaks = list?.speech && list.speech !== "local" ? SERVICE_NAMES[list.speech] : null;
  const line = privacyLine(t, service, notes);
  return (
    <Page title={t("privacy.title")} lead={t("privacy.lead")}>
      <p className="sk-privacy-line">
        <Icon name={speaks ? "world" : "shield-check"} />
        {speaks ? [t("tidy.privacyTop", { service: speaks }), service && t("tidy.privacyText", { service }), notes && t("tidy.privacyNotes")].filter(Boolean).join(" ") : line}
      </p>
      <PrivacyCard s={s} mic={mic} speaks={speaks} service={service} />
      {blocked && (
        <Banner tone="warning" title={t("privacy.blockedTitle")}>
          {t("privacy.blockedBody")}
        </Banner>
      )}
      <StorageSection onOpenMeetings={onOpenMeetings} />
    </Page>
  );
}
