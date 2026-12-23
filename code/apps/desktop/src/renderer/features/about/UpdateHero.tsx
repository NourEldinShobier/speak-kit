import { useState } from "react";
import { Banner, Button, Logo, Modal, ProgressBar, StatusPill } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { updateErrorText } from "../../../shared/error-text";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";
import { api } from "../../ui";

type Tone = "blue" | "green" | "red" | "orange";

/** The notes of the version that is running, in a dialog; a version without kept notes points at the release page. */
export function WhatsNew({ s }: { s: AppState }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const kept = s.config.whatsNew;
  const notes = kept.version === s.version ? kept.notes : [];
  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="about-whats-new">
        {t("s.about.seeNew")}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("update.whatsNewTitle", { version: s.version })}
        width={440}
        footer={
          <>
            <Button onClick={() => api.openExternal("release-notes")}>{t("s.about.releaseNotes")}</Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              {t("common.close")}
            </Button>
          </>
        }
      >
        {notes.length > 0 ? (
          <ul className="sk-notes" data-testid="whatsnew-notes">
            {notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        ) : (
          <p className="sk-modal-text" style={{ margin: 0 }}>
            {t("update.noNotes")}
          </p>
        )}
      </Modal>
    </>
  );
}

/** The pill beside the version and the plain line under it, for each stage of the update. Checking is a quiet label, never a banner. */
export function UpdateHero({ s, embedded = false }: { s: AppState; embedded?: boolean }) {
  const { t } = useT();
  const u = s.update;
  let tone: Tone | undefined;
  let pillTone: Tone | undefined;
  let pill: string | undefined;
  let line: string | undefined;
  let progress: number | "busy" | undefined;
  let barLabel = t("update.checking");
  const installed = u.kind === "idle" && s.config.whatsNew.version === s.version;
  switch (u.kind) {
    case "checking":
      tone = "blue";
      pill = t("update.checking");
      line = `${t("update.checking")}.`;
      progress = "busy";
      break;
    case "available":
    case "manual":
      tone = "blue";
      // The banner below carries the sentence ("Speak Kit x is available"): the hero says it once, with the pill.
      pill = t("update.pillAvailable");
      break;
    case "downloading":
      tone = "blue";
      pill = t("update.downloadLabel");
      line = t("update.downloading", { version: u.version, percent: u.percent });
      progress = u.percent;
      break;
    case "ready":
      tone = "green";
      pill = t("update.pillReady");
      break;
    case "restarting":
      tone = "blue";
      pill = t("update.installing");
      line = t("update.restarting", { version: u.version });
      progress = "busy";
      barLabel = t("update.installing");
      break;
    case "error": {
      const err = updateErrorText(u.error, u.phase);
      tone = "red";
      pill = t("update.pillFailed");
      line = `${err.title} ${err.body}`;
      break;
    }
    case "idle":
      tone = "blue";
      if (u.checkedAtMs) {
        pillTone = "green";
        pill = t("s.about.upToDate");
      }
      if (installed) line = t("update.installedNote", { version: s.version });
      else line = u.checkedAtMs ? t("s.about.upToDateBody") : t("update.background");
      break;
    case "unsupported":
      line = t("update.portable", { version: s.version });
      break;
  }
  return (
    <>
    <div className={`sk-about-hero${tone ? ` sk-about-hero--${tone}` : ""}`} data-testid="about-hero" data-update={u.kind}>
      <span className="sk-about-hero__logo">
        <Logo size={44} />
      </span>
      <div className="sk-about-hero__text">
        <div className="sk-about-hero__title">
          <b>{embedded ? "Speak Kit" : `Speak Kit ${s.version}`}</b>
          {tone && pill && <StatusPill tone={pillTone ?? tone}>{pill}</StatusPill>}
        </div>
        {line && <span role={u.kind === "downloading" ? undefined : "status"}>{line}</span>}
      </div>
      {progress !== undefined && (
        <div className="sk-about-hero__bar">{progress === "busy" ? <ProgressBar thin label={barLabel} /> : <ProgressBar thin value={progress} label={t("update.downloadLabel")} />}</div>
      )}
    </div>
    {u.kind === "unsupported" && (
      <Banner tone="info" title={t("update.offTitle")}>
        {t("update.offBody")}
      </Banner>
    )}
    </>
  );
}
