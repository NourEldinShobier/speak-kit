import { useState } from "react";
import { Button, Icon, Modal, type IconName } from "@speakkit/ui";
import type { RewriteProviderList } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { dictation } from "../dictation-bridge";

export function Choice({ icon, title, hint, selected, onSelect }: { icon: IconName; title: string; hint: string; selected: boolean; onSelect(): void }) {
  return (
    <button type="button" role="radio" aria-checked={selected} className="tdy-choice" onClick={onSelect} {...(selected && { "data-autofocus": true })}>
      <span className="tdy-choice__icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="tdy-choice__text">
        <b>{title}</b>
        <span>{hint}</span>
      </span>
      <i className="tdy-choice__dot" aria-hidden="true" />
    </button>
  );
}

/** Where text is tidied. The online choice goes straight on to the service screen. */
export function ChooseDialog({ list, reload, onOnline, onClose }: { list: RewriteProviderList; reload(): Promise<void>; onOnline(): void; onClose(): void }) {
  const { t } = useT();
  const [local, setLocal] = useState(list.writer === "local");
  const [failed, setFailed] = useState(false);
  const done = async () => {
    if (!local || list.writer === "local") return onClose();
    try {
      await dictation.rewriteSetWriter("local");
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
      title={t("tidy.row")}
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
      <p className="tdy-lead">{t("tidy.explain")}</p>
      <div className="tdy-choices" role="radiogroup" aria-label={t("tidy.row")}>
        <Choice
          icon="device-desktop"
          title={t("tidy.thisComputer")}
          hint={t((list.speech ?? "local") === "local" ? "tidy.nothingLeaves" : "tidy.textLocal")}
          selected={local}
          onSelect={() => setLocal(true)}
        />
        <Choice icon="world" title={t("tidy.online")} hint={t("tidy.onlineHint")} selected={!local} onSelect={onOnline} />
      </div>
      <ChooseNotes keptKey={local && list.providers.some((p) => p.hasKey)} failed={failed} />
    </Modal>
  );
}

/** Under the choices: the saved key stays, or the change did not work. */
function ChooseNotes({ keptKey, failed }: { keptKey: boolean; failed: boolean }) {
  const { t } = useT();
  return (
    <>
      {keptKey && (
        <p className="tdy-note">
          <Icon name="lock" size={16} />
          {t("tidy.staysSaved")}
        </p>
      )}
      {failed && (
        <p className="tdy-error" role="alert">
          {t("tidy.failed")}
        </p>
      )}
    </>
  );
}
