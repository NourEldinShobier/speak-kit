import { Button, Icon } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { hotkeyText } from "../../../shared/dictation/keys";
import { useDictation } from "../dictation";
import { useT } from "../../i18n";
import { Back, Foot, Frame } from "./Frame";
import { useMic } from "./mic";
import { connectPhase, type WizardStep } from "./model";

const todoIcon = (id: string) => (id === "browser" ? "world" : "keyboard");

/** After a restart in the middle of setup: what is already in place, read again every time the window opens. */
export function ResumeStep({ s, at, onBack, onContinue, onTry }: { s: AppState; at: WizardStep; onBack(): void; onContinue(): void; onTry(): void }) {
  const { t } = useT();
  const mic = useMic();
  const d = useDictation();
  const micOk = mic === "granted";
  const modelOk = !!d?.modelInstalled;
  const rows = [
    { id: "mic", ok: micOk, title: t("setup.microphone"), sub: t(micOk ? "setup.micAllowed" : "setup.micNone") },
    { id: "model", ok: modelOk, title: t("setup.modelName"), sub: t(modelOk ? "setup.resumeInstalled" : "setup.modelTitle") },
    {
      id: "try",
      ok: false,
      title: t("setup.resumeShortcut"),
      sub: t("setup.resumeShortcutSub").replace("{key}", d ? hotkeyText(d.settings.hotkey) : ""),
      action: <Button onClick={onTry}>{t("setup.tryIt")}</Button>,
    },
    { id: "browser", ok: connectPhase(s.pairing.lastSeenMs) === "connected", title: t("setup.chipBrowser"), sub: t("setup.resumeBrowserSub") },
  ];
  const done = rows.filter((r) => r.ok).length;
  return (
    <Frame
      at={at}
      title={t("setup.backTitle")}
      sub={t("setup.backSub")}
      foot={
        <Foot note={t("setup.resumeCount").replace("{n}", String(done))} back={<Back onClick={onBack} />}>
          <Button variant="primary" size="lg" onClick={onContinue}>
            {t("setup.continue")}
          </Button>
        </Foot>
      }
    >
      <div className="lm-card sk-card">
        {rows.map((r) => (
          <div className="sk-row" key={r.id}>
            <span className={`sk-tile ${r.ok ? "sk-tile--green" : "sk-tile--grey"}`}>
              <Icon name={r.ok ? "circle-check" : todoIcon(r.id)} size={18} />
            </span>
            <div className="sk-row__text">
              <strong>{r.title}</strong>
              <span>{r.sub}</span>
            </div>
            {r.action}
          </div>
        ))}
      </div>
    </Frame>
  );
}
