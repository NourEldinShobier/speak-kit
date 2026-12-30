import { useState } from "react";
import { Button, Icon, TextInput, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { hotkeyLabels } from "../../../shared/dictation/keys";
import { useT } from "../../i18n";
import { dictation, platformName } from "./api";
import { useInputCount } from "./AudioCards";
import "./dictation-page.css"; // the status card's styles

export const downloadPct = (s: DictationStatus) => {
  const p = s.models.find((m) => m.progress)?.progress;
  if (!p) return null;
  return p.kind === "preparing" ? 0 : Math.round(p.fraction * 100);
};

type CardState = "download" | "nomic" | "off" | "ready";

/** The status says "none" until a microphone is first opened, so it is not believed once the system lists an input. */
function cardState(s: DictationStatus, pct: number | null, inputs: number | undefined): CardState {
  if (!s.modelInstalled && pct !== null) return "download";
  if (s.mic.kind === "none" && !inputs) return "nomic";
  return s.settings.enabled ? "ready" : "off";
}

function cardCopy(state: CardState, { pct, shortcut }: { pct: number | null; shortcut: string }, t: ReturnType<typeof useT>["t"]) {
  switch (state) {
    case "download":
      return { icon: "download" as const, title: t("dp.statusDownload", { pct: pct ?? 0 }), line: t("dp.statusDownloadSub") };
    case "nomic":
      return { icon: "alert-circle" as const, title: t("dp.statusNoMic"), line: t("dp.statusNoMicSub") };
    case "off":
      return { icon: "microphone" as const, title: t("dp.statusOff"), line: t("dp.statusOffSub", { key: shortcut }) };
    case "ready":
      return { icon: "microphone" as const, title: t("dp.statusReady", { key: shortcut }), line: t("dp.statusReadySub") };
  }
}

/** Ready, off, no microphone or downloading: what dictation can do now, with the try-it field when it can. */
export function StatusCard({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const [tried, setTried] = useState("");
  const shortcut = hotkeyLabels(s.settings.hotkey, platformName()).join(" + ");
  const pct = downloadPct(s);
  const state = cardState(s, pct, useInputCount(true));
  const { icon, title, line } = cardCopy(state, { pct, shortcut }, t);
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
      {state === "ready" && (
        <TextInput icon="microphone" frameClassName="dp-try" aria-label={t("dp.tryIt")} placeholder={t("dp.tryField", { key: shortcut })} value={tried} onChange={(e) => setTried(e.target.value)} />
      )}
    </div>
  );
}
