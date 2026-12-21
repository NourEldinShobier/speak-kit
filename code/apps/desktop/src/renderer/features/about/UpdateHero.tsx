import { Logo, ProgressBar, StatusPill } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { updateErrorText } from "../../error-text";
import { useT } from "../../i18n";

type Tone = "blue" | "green" | "red" | "orange";

/** The pill beside the version and the plain line under it, for each stage of the update. Checking is a quiet label, never a banner. */
export function UpdateHero({ s }: { s: AppState }) {
  const { t } = useT();
  const u = s.update;
  let tone: Tone | undefined;
  let pill: string | undefined;
  let line: string | undefined;
  let progress: number | "busy" | undefined;
  let barLabel = t("update.checking");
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
      pill = t("update.pillAvailable");
      line = t("update.available", { version: u.version });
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
      line = t("update.ready", { version: u.version });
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
      line = u.checkedAtMs ? t("update.upToDate") : t("update.background");
      break;
    case "unsupported":
      line = t("update.unsupported");
      break;
  }
  return (
    <div className={`sk-about-hero${tone ? ` sk-about-hero--${tone}` : ""}`} data-testid="about-hero" data-update={u.kind}>
      <Logo size={48} />
      <div className="sk-about-hero__text">
        <div className="sk-about-hero__title">
          <b>Speak Kit {s.version}</b>
          {tone && pill && <StatusPill tone={tone}>{pill}</StatusPill>}
        </div>
        <span role={u.kind === "downloading" ? undefined : "status"}>{line}</span>
      </div>
      {progress !== undefined && (
        <div className="sk-about-hero__bar">{progress === "busy" ? <ProgressBar thin label={barLabel} /> : <ProgressBar thin value={progress} label={t("update.downloadLabel")} />}</div>
      )}
    </div>
  );
}
