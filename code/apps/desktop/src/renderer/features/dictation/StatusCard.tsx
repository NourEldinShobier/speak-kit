import { useState } from "react";
import { Button, Icon, TextInput, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { hotkeyLabels } from "../../../shared/dictation/keys";
import { useT } from "../../i18n";
import { dictation, platformName } from "./api";

export const downloadPct = (s: DictationStatus) => {
  const p = s.models.find((m) => m.progress)?.progress;
  return p ? (p.kind === "preparing" ? 0 : Math.round(p.fraction * 100)) : null;
};

/** Ready, off, no microphone or downloading: what dictation can do now, with the try-it field when it can. */
export function StatusCard({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const [tried, setTried] = useState("");
  const shortcut = hotkeyLabels(s.settings.hotkey, platformName()).join(" + ");
  const pct = downloadPct(s);
  const state = !s.modelInstalled && pct !== null ? "download" : s.mic.kind === "none" ? "nomic" : s.settings.enabled ? "ready" : "off";
  const icon = state === "download" ? "download" : state === "nomic" ? "alert-circle" : "microphone";
  const title = state === "download" ? t("dp.statusDownload", { pct: pct ?? 0 }) : state === "nomic" ? t("dp.statusNoMic") : state === "off" ? t("dp.statusOff") : t("dp.statusReady", { key: shortcut });
  const line = state === "download" ? t("dp.statusDownloadSub") : state === "nomic" ? t("dp.statusNoMicSub") : state === "off" ? t("dp.statusOffSub", { key: shortcut }) : t("dp.statusReadySub");
  return (
    <div className="lm-card dp-status" data-state={state} data-testid="dictation-status">
      <div className="dp-status__top">
        <span className="dp-status__icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <div className="dp-status__text">
          <h2>{title}</h2>
          <p>{line}</p>
        </div>
        {state === "download" && <progress className="dp-status__progress" max={100} value={pct ?? 0} aria-label={title} />}
        {state === "nomic" && (
          <Button iconLeft="refresh" onClick={() => void dictation.micDevices()}>
            {t("dp.checkAgain")}
          </Button>
        )}
        {(state === "ready" || state === "off") && <Toggle aria-label={t("dp.toggle")} checked={s.settings.enabled} disabled={!s.supported} onChange={(on) => void dictation.setEnabled(on)} />}
      </div>
      {state === "ready" && <TextInput icon="microphone" frameClassName="dp-try" aria-label={t("dp.tryIt")} placeholder={t("dp.tryField", { key: shortcut })} value={tried} onChange={(e) => setTried(e.target.value)} />}
    </div>
  );
}
