import { Button, Icon, IconButton, ProgressBar, Toggle } from "@speakkit/ui";
import { useState } from "react";
import type { TrayPanelAction, TrayPanelRows, TrayPanelView } from "../../../shared/tray-panel";
import "../../../shared/i18n/packs/main";
import { useT } from "../../i18n";

type Act = (a: TrayPanelAction) => void;

function clock(total: number): string {
  const h = Math.floor(total / 3600);
  const m = String(Math.floor(total / 60) % 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${m.padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "10 minutes ago", in the interface language. */
function ago(at: number, locale: string): string {
  const min = Math.round((at - Date.now()) / 60_000);
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (min > -60) return f.format(min, "minute");
  if (min > -1440) return f.format(Math.round(min / 60), "hour");
  return f.format(Math.round(min / 1440), "day");
}

/** What is happening now, above the rows: dictating or exporting, each with its Cancel. */
function Status({ view, act }: { view: TrayPanelView; act: Act }) {
  const { t } = useT();
  if (view.mode === "dictating")
    return (
      <div className="tp-status tp-status--green" data-testid="tray-panel-dictating">
        <div role="status">
          <span className="tp-status__eyebrow">{t("tray.panelDictating")}</span>
          <b>{t("tray.panelListening", { key: view.key })}</b>
          {view.app && <span>{t("tray.panelInto", { app: view.app })}</span>}
        </div>
        <Button className="tp-small" onClick={() => act("cancel-dictation")}>
          {t("tray.panelCancel")}
        </Button>
      </div>
    );
  if (view.mode !== "exporting") return null;
  return (
    <div className="tp-status" data-testid="tray-panel-exporting">
      <div>
        <span className="tp-status__eyebrow" role="status">
          {t("tray.panelExporting")}
        </span>
        <b className="tp-clip">{view.name}</b>
        <span className="tp-status__row">
          <span>{view.sentence ? t("tray.panelSentence", view.sentence) : ""}</span>
          <span>{view.percent}%</span>
        </span>
        <ProgressBar thin value={view.percent} label={t("tray.panelExporting")} />
      </div>
      <Button className="tp-small" onClick={() => act("cancel-export")}>
        {t("tray.cancelExport")}
      </Button>
    </div>
  );
}

function Reading({ reading, act }: { reading: NonNullable<TrayPanelRows["reading"]>; act: Act }) {
  const { t } = useT();
  return (
    <div className="tp-status" data-testid="tray-panel-reading">
      <div>
        <span className="tp-status__eyebrow" role="status">
          {t(reading.paused ? "tray.readingPaused" : "tray.reading", { n: reading.n, total: reading.total })}
        </span>
        <p dir="auto">{reading.title}</p>
      </div>
      <span className="tp-status__buttons">
        <Button className="tp-small" iconLeft={reading.paused ? "player-play" : "player-pause"} onClick={() => act(reading.paused ? "resume" : "pause")}>
          {t(reading.paused ? "tray.resume" : "tray.pause")}
        </Button>
        <Button className="tp-small" iconLeft="player-stop" onClick={() => act("stop")}>
          {t("tray.stop")}
        </Button>
      </span>
    </div>
  );
}

/** The line under "Dictation": broken, how to talk, or off. */
function dictationHint(d: NonNullable<TrayPanelView["dictation"]>, t: ReturnType<typeof useT>["t"]) {
  if (d.failed) return t("tray.notWorking");
  return d.on ? t("tray.talk", { key: d.key }) : t("tray.dictationOff");
}

/** The dictation switch and the meeting row. */
function Rows({ view, act }: { view: TrayPanelView; act: Act }) {
  const { t } = useT();
  const d = view.dictation;
  const m = view.meeting;
  return (
    <div className="lm-card">
      {d && (
        <div className="tp-row">
          <span className="tp-row__text">
            <b>{t("tray.dictation")}</b>
            <span>{dictationHint(d, t)}</span>
          </span>
          <Toggle checked={d.on && !d.failed} disabled={d.failed} aria-label={t("tray.dictation")} onChange={() => act("dictation")} />
        </div>
      )}
      {m ? (
        <div className="tp-row">
          {/* Opens the recording page. */}
          <button type="button" className="tp-row__open" onClick={() => act("open-meeting")}>
            <span className="tp-row__text">
              <b className="tp-clip" dir="auto">
                {m.title}
              </b>
              <span>{t("tray.recordingSources")}</span>
            </span>
          </button>
          <Button className="tp-small" iconLeft="player-stop" aria-label={t("tray.stopMeeting")} onClick={() => act("stop-meeting")}>
            {t("tray.stop")}
          </Button>
        </div>
      ) : (
        <button type="button" className="tp-row tp-row--button" onClick={() => act("record-meeting")}>
          <span className="tp-row__text">
            <b>{t("tray.record")}</b>
            <span>{t("tray.recordHint")}</span>
          </span>
          <Icon name="chevron-right" />
        </button>
      )}
    </div>
  );
}

function Last({ last, act }: { last: NonNullable<TrayPanelRows["last"]>; act: Act }) {
  const { t, locale } = useT();
  const [copied, setCopied] = useState<number>();
  return (
    <section className="tp-last" aria-labelledby="tp-last">
      <h2 id="tp-last">{t("tray.lastDictation")}</h2>
      <div className="lm-card">
        <div className="tp-row">
          <span className="tp-row__text">
            <b className="tp-clip" dir="auto">
              {last.text}
            </b>
            <span className="tp-clip">{[last.app, ago(last.at, locale)].filter(Boolean).join(", ")}</span>
          </span>
          <IconButton
            name={copied === last.at ? "check" : "copy"}
            label={t("tray.copyLast")}
            onClick={() => {
              setCopied(last.at);
              act("copy-last");
            }}
          />
        </div>
      </div>
    </section>
  );
}

/** The tray panel: what is happening now, the quick actions, the last dictation, Open Speak Kit and Quit. */
export function TrayPanel({ view, act }: { view: TrayPanelView; act: Act }) {
  const { t } = useT();
  return (
    <main className="tp" data-testid="tray-panel" data-mode={view.mode}>
      <header className="tp-head">
        <b>Speak Kit</b>
        {view.meeting && (
          <span className="tp-rec">
            <i aria-hidden="true" />
            {t("tray.recordingTime", { time: clock(view.meeting.seconds) })}
          </span>
        )}
        <IconButton name="adjustments-horizontal" label={t("tray.settings")} onClick={() => act("settings")} />
      </header>
      <Status view={view} act={act} />
      {view.reading && <Reading reading={view.reading} act={act} />}
      {view.dictation?.failed && (
        <div className="tp-banner" role="alert">
          <Icon name="alert-circle" />
          <span>
            <b>{t("tray.stoppedTitle")}</b>
            {t("tray.stoppedBody")}
          </span>
          <Button className="tp-small" onClick={() => act("restart-dictation")}>
            {t("tray.restart")}
          </Button>
        </div>
      )}
      <Rows view={view} act={act} />
      {view.last && <Last last={view.last} act={act} />}
      <Button className="tp-open" onClick={() => act("open")}>
        {t("tray.open")}
      </Button>
      <button type="button" className="tp-quit" onClick={() => act("quit")}>
        <Icon name="power" />
        {t("tray.quit")}
      </button>
    </main>
  );
}
