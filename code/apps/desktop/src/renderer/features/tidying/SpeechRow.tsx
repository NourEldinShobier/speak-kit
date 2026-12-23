import { useState } from "react";
import { Button, Modal, SettingRow, onArrowKeys } from "@speakkit/ui";
import type { RewriteProviderList } from "../../../shared/dictation/contract";
import "../../../shared/i18n/packs/tidying";
import { useT } from "../../i18n";
import { dictation } from "../dictation-bridge";
import { Choice } from "./ChooseDialog";
import { SERVICE_NAMES } from "./model";
import { ServiceDialog } from "./ServiceDialog";
import "./tidying.css";
import { useProviders } from "./useProviders";

function SpeechChoose({ list, reload, onOnline, onClose }: { list: RewriteProviderList; reload(): Promise<void>; onOnline(): void; onClose(): void }) {
  const { t } = useT();
  const current = (list.speech ?? "local") === "local";
  const [local, setLocal] = useState(current);
  const [failed, setFailed] = useState(false);
  const done = async () => {
    if (!local || current) return onClose();
    try {
      const set = await dictation.speechSetWriter("local");
      if (!set.ok) return setFailed(true);
      await reload();
      onClose();
    } catch {
      setFailed(true);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t("tidy.speechRow")}
      className="tdy-dialog"
      footer={
        <>
          <Button onClick={onClose}>{t("tidy.cancel")}</Button>
          <Button variant="primary" onClick={() => void done()}>
            {t("tidy.done")}
          </Button>
        </>
      }
    >
      <div className="tdy-choices" role="radiogroup" aria-label={t("tidy.speechRow")} onKeyDown={onArrowKeys("[role=radio]", true)}>
        <Choice icon="device-desktop" title={t("tidy.thisComputer")} hint={t("tidy.nothingLeaves")} selected={local} onSelect={() => setLocal(true)} />
        <Choice icon="world" title={t("tidy.online")} hint={t("tidy.onlineHint")} selected={!local} onSelect={onOnline} />
      </div>
      {failed && (
        <p className="tdy-error" role="alert">
          {t("tidy.failed")}
        </p>
      )}
    </Modal>
  );
}

/** "Turn speech into text with": this computer, or an online service that gets the voice recording. */
export function SpeechRow({ className }: { className?: string }) {
  const { t } = useT();
  const { list, reload } = useProviders();
  const [step, setStep] = useState<"choose" | "service" | null>(null);
  if (!list) return null;
  const service = list.speech && list.speech !== "local" ? SERVICE_NAMES[list.speech] : null;
  const value = service ?? t("tidy.thisComputer");
  const close = () => setStep(null);
  return (
    <>
      <SettingRow
        {...(className && { className })}
        label={t("tidy.speechRow")}
        description={service ? t("tidy.voiceSent", { service }) : t("tidy.voiceStays")}
        control={
          <Button size="sm" aria-haspopup="dialog" aria-label={`${t("tidy.speechRow")}: ${value}`} onClick={() => setStep("choose")}>
            {value}
          </Button>
        }
      />
      {step === "choose" && <SpeechChoose list={list} reload={reload} onOnline={() => setStep("service")} onClose={close} />}
      {step === "service" && <ServiceDialog speech list={list} reload={reload} onBack={() => setStep("choose")} onClose={close} />}
    </>
  );
}
