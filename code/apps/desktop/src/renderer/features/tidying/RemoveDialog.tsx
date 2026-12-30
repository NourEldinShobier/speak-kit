import { useState } from "react";
import { Button, Modal } from "@speakkit/ui";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import { useT } from "../../i18n";
import { useAppState } from "../../ui";
import { dictation } from "../dictation-bridge";
import { SERVICE_NAMES } from "./model";

/** Asked once before a key is removed. The OpenAI key is also the one voice chat and transcript notes use. */
export function RemoveDialog({ id, speech, tidies, onCancel, onRemoved }: { id: RewriteProviderId; speech?: boolean; tidies?: boolean; onCancel(): void; onRemoved(): Promise<void> }) {
  const { t } = useT();
  const app = useAppState();
  const [failed, setFailed] = useState(false);
  const remove = async () => {
    try {
      await dictation.rewriteRemoveKey(id);
      await onRemoved();
    } catch {
      setFailed(true);
    }
  };
  return (
    <Modal
      open
      onClose={onCancel}
      title={t("tidy.removeTitle", { service: SERVICE_NAMES[id] })}
      className="tdy-dialog"
      footer={
        <>
          <Button data-autofocus onClick={onCancel}>
            {t("tidy.cancel")}
          </Button>
          <Button variant="danger" onClick={() => void remove()}>
            {t("tidy.removeKey")}
          </Button>
        </>
      }
    >
      {speech && <p className="tdy-text">{t("tidy.removeSpeech")}</p>}
      {(tidies || !speech) && <p className="tdy-text">{t("tidy.removeBody")}</p>}
      {id === "openai" && <p className="tdy-text">{t(app?.config.transcripts.notes ? "tidy.sharedNotes" : "tidy.sharedVoice")}</p>}
      {failed && (
        <p className="tdy-error" role="alert">
          {t("tidy.failed")}
        </p>
      )}
    </Modal>
  );
}
