import { Button, Icon, IconButton, Logo, ProgressBar } from "@speakkit/ui";
import type { TrayPanelAction, TrayPanelView } from "../../../shared/tray-panel";
import "../../../shared/i18n/packs/main";
import { useT } from "../../i18n";

/** The status block of each view: its eyebrow, headline, detail line and tone. */
function Status({ view }: { view: TrayPanelView }) {
  const { t } = useT();
  if (view.mode === "dictating")
    return (
      <div className="tp-status tp-status--green" data-testid="tray-panel-dictating">
        <span className="tp-status__tile">
          <Icon name="microphone" size={20} />
        </span>
        <div className="tp-status__text" role="status">
          <span className="tp-status__eyebrow">{t("tray.panelDictating")}</span>
          <b>{t("tray.panelListening", { key: view.key })}</b>
          {view.app && <span className="tp-status__row">{t("tray.panelInto", { app: view.app })}</span>}
        </div>
      </div>
    );
  if (view.mode === "exporting")
    return (
      <div className="tp-status tp-status--blue" data-testid="tray-panel-exporting">
        <span className="tp-status__tile">
          <Icon name="download" size={20} />
        </span>
        <div className="tp-status__text">
          <span className="tp-status__eyebrow" role="status">
            {t("tray.panelExporting")}
          </span>
          <b className="tp-status__name">{view.name}</b>
          <span className="tp-status__row">
            <span>{view.sentence ? t("tray.panelSentence", view.sentence) : ""}</span>
            <span>{view.percent}%</span>
          </span>
          <ProgressBar thin value={view.percent} label={t("tray.panelExporting")} />
        </div>
      </div>
    );
  return (
    <div className="tp-status" data-testid="tray-panel-idle">
      <div className="tp-status__text" role="status">
        <b>{t("tray.panelIdle")}</b>
        {view.key && <span>{t("tray.hold", { key: view.key })}</span>}
      </div>
    </div>
  );
}

/** The tray panel: the logo and a settings button, what is happening now, and Open Speak Kit (beside Cancel while dictating or exporting). */
export function TrayPanel({ view, act }: { view: TrayPanelView; act(a: TrayPanelAction): void }) {
  const { t } = useT();
  const cancel =
    view.mode === "dictating"
      ? { label: t("tray.panelCancel"), action: "cancel-dictation" as const }
      : view.mode === "exporting"
        ? { label: t("tray.cancelExport"), action: "cancel-export" as const }
        : undefined;
  return (
    <main className="tp" data-testid="tray-panel" data-mode={view.mode}>
      <header className="tp-head">
        <Logo size={20} />
        <b>Speak Kit</b>
        <IconButton name="adjustments" label={t("tray.settings")} onClick={() => act("settings")} />
      </header>
      <Status view={view} />
      <footer className="tp-foot">
        {cancel && <Button onClick={() => act(cancel.action)}>{cancel.label}</Button>}
        <Button autoFocus variant="primary" onClick={() => act("open")}>
          {t("tray.open")}
        </Button>
      </footer>
    </main>
  );
}
