import { Banner, Button, Icon, LoadingLabel, Modal, Popover, ProgressBar, StatusPill } from "@speakkit/ui";
import { useState } from "react";
import { listOf } from "../shared/i18n";
import type { AppState } from "../shared/ipc";
import { updateBlockers, type UpdateAction } from "../shared/updates";
import { updateErrorText } from "../shared/error-text";
import { useT } from "./i18n";
import { useDictation } from "./features/dictation-bridge";
import { api } from "./ui";
import { isMac } from "../shared/platform";

/** The lines of the release the update brings, when it has any. */
function UpdateNotes({ notes }: { notes?: string[] | undefined }) {
  const { t } = useT();
  if (!notes?.length) return null;
  return (
    <ul className="sk-notes" data-testid="update-notes" aria-label={t("update.notes")}>
      {notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
}

const act = (a: UpdateAction) => () => void api.updateAction(a);

// The pieces below are plain functions, not components: the element tree stays one, so focus survives a change of step.
type Text = ReturnType<typeof useT>["t"];
type Updates = { [U in AppState["update"] as U["kind"]]: U };

function availableBanner(u: Updates["available"], t: Text) {
  return (
    <Banner
      tone="info"
      title={t("update.available", { version: u.version })}
      action={
        <Button size="sm" variant="primary" onClick={act("download")}>
          {t("update.download")}
        </Button>
      }
    >
      {t("update.availableBody")}
      <UpdateNotes notes={u.notes} />
    </Banner>
  );
}

function dictatingModal(onKeep: () => void, t: Text) {
  return (
    <Modal
      open
      onClose={onKeep}
      title={t("update.dictatingTitle")}
      icon={<Icon name="alert-circle" size={20} />}
      iconTone="orange"
      width={440}
      footer={
        <>
          <Button data-autofocus onClick={onKeep}>
            {t("update.keepDictating")}
          </Button>
          <Button variant="danger" onClick={act("install-now-anyway")}>
            {t("update.restartAnyway")}
          </Button>
        </>
      }
    >
      <p className="sk-modal-text" data-testid="update-confirm-dictating" style={{ margin: 0 }}>
        {t("update.dictatingBody")}
      </p>
    </Modal>
  );
}

/** Names the reading and exports that a restart would stop. */
function busyConfirm({ u, b, onKeep }: { u: Updates["ready"]; b: ReturnType<typeof updateBlockers>; onKeep: () => void }, { t, locale }: ReturnType<typeof useT>) {
  return (
    <div data-testid="update-confirm">
      <Banner
        tone="warning"
        title={t("update.restartTitle", { version: u.version })}
        action={
          <div className="sk-row-actions">
            <Button size="sm" onClick={onKeep}>
              {t("update.keepWorking")}
            </Button>
            <Button size="sm" variant="danger" onClick={act("install-now-anyway")}>
              {t("update.restartAnyway")}
            </Button>
          </div>
        }
      >
        {listOf(
          locale,
          [b.reading && t("update.stopsReading"), b.exports > 0 && t("update.stopsExports", { n: b.exports })].filter((x): x is string => !!x),
        )}
        . {t("update.chooseOnQuit")}
      </Banner>
    </div>
  );
}

/** `onRestart` either installs or, while something is running, asks first. */
function readyBanner(u: Updates["ready"], onRestart: () => void, t: Text) {
  return (
    <div data-testid="update-ready">
      <Banner
        tone="info"
        icon="circle-check"
        title={t("update.ready", { version: u.version })}
        action={
          <div className="sk-row-actions">
            {!u.onQuit && (
              <Button size="sm" onClick={act("install-on-quit")}>
                {t("update.installOnQuit")}
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={onRestart}>
              {t("update.restartNow")}
            </Button>
          </div>
        }
      >
        {u.onQuit ? t("update.onQuitBody") : t("update.restartBody")}
        <UpdateNotes notes={u.notes} />
      </Banner>
    </div>
  );
}

/** A downloaded update: the banner, or the question that comes first when a restart would cut work off. */
function readyStep(u: Updates["ready"], at: { s: AppState; dictating: boolean; confirm: boolean; setConfirm: (open: boolean) => void }, i18n: ReturnType<typeof useT>) {
  const b = updateBlockers(at.s);
  const busy = b.reading || b.exports > 0 || at.dictating;
  const keep = () => at.setConfirm(false);
  if (at.confirm && at.dictating && !u.onQuit) return dictatingModal(keep, i18n.t);
  if (at.confirm && busy && !u.onQuit) return busyConfirm({ u, b, onKeep: keep }, i18n);
  return readyBanner(u, busy ? () => at.setConfirm(true) : act("install-now"), i18n.t);
}

function manualBanner(u: Updates["manual"], t: Text) {
  return (
    <div data-testid="update-manual">
      <Banner
        tone="info"
        title={t("update.available", { version: u.version })}
        action={
          <div className="sk-row-actions">
            <Button size="sm" onClick={act("open-release")}>
              {t("nav.releaseNotes")}
            </Button>
            <Button size="sm" variant="primary" onClick={act("open-release")}>
              {t("update.download")}
            </Button>
          </div>
        }
      >
        {t("update.manualBody")}
        <UpdateNotes notes={u.notes} />
      </Banner>
    </div>
  );
}

function errorBanner(u: Updates["error"], t: Text) {
  const err = updateErrorText(u.error, u.phase);
  return (
    <Banner
      tone="error"
      title={err.title}
      action={
        <Button size="sm" onClick={act("check")}>
          {t("common.tryAgain")}
        </Button>
      }
    >
      {err.body}
    </Banner>
  );
}

/** The update flow in one place (Settings > About and the title bar popover). Nothing here installs without a click. */
export function UpdateCard({ s }: { s: AppState }) {
  const u = s.update;
  const i18n = useT();
  const { t } = i18n;
  const [confirm, setConfirm] = useState(false);
  const phase = useDictation()?.phase;
  const dictating = phase === "recording" || phase === "locked";
  switch (u.kind) {
    case "unsupported":
      return <p className="sk-modal-text">{t(isMac(s.platform) ? "update.unsupportedMac" : "update.unsupported")}</p>;
    case "idle":
      return (
        <div className="sk-row-actions" data-testid="update-idle">
          <span>{u.checkedAtMs ? t("update.upToDate") : t("update.background")}</span>
          <Button size="sm" onClick={act("check")}>
            {t("update.check")}
          </Button>
        </div>
      );
    case "checking":
      return <LoadingLabel>{t("update.checking")}</LoadingLabel>;
    case "available":
      return availableBanner(u, t);
    case "downloading":
      return (
        <div data-testid="update-downloading">
          <p className="sk-modal-text">{t("update.downloading", { version: u.version, percent: u.percent })}</p>
          <ProgressBar value={u.percent} label={t("update.downloadLabel")} />
        </div>
      );
    case "ready":
      return readyStep(u, { s, dictating, confirm, setConfirm }, i18n);
    case "manual":
      return manualBanner(u, t);
    case "restarting":
      return <LoadingLabel>{t("update.restarting", { version: u.version })}</LoadingLabel>;
    case "error":
      return errorBanner(u, t);
  }
}

/** Green pill in the title bar once an update is downloaded; opens the same card in a popover. */
export function UpdatePill({ s }: { s: AppState }) {
  const u = s.update;
  const { t } = useT();
  if (u.kind !== "ready" && u.kind !== "manual") return null;
  return (
    <Popover
      title={u.kind === "ready" ? t("update.pillReady") : t("update.pillAvailable")}
      side="bottom"
      align="end"
      width={380}
      trigger={(tp) => (
        <button type="button" className="sk-pillbtn" data-testid="update-pill" {...tp}>
          <StatusPill tone="green" icon="circle-check">
            {u.kind === "ready" ? t("update.pillReady") : t("update.pillAvailable")} · {u.version}
          </StatusPill>
        </button>
      )}
    >
      <UpdateCard s={s} />
    </Popover>
  );
}

/** Small card while the update installs. */
export function UpdatingCard({ s }: { s: AppState }) {
  const { t } = useT();
  if (s.update.kind !== "restarting") return null;
  return (
    <div className="sk-updating" role="status" data-testid="updating-card">
      <b>{t("update.updatingTo", { version: s.update.version })}</b>
      <span>{t("update.reopens")}</span>
      <ProgressBar thin label={t("update.installing")} />
    </div>
  );
}
