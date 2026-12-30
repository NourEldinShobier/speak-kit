import { Button, TextInput } from "@speakkit/ui";
import { useState } from "react";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { MAX_OTHERS_NAME, nameToSave } from "./others-name";
import { MeetingDialog } from "./parts";

/** Names "Others" in one meeting. An empty name restores "Others". */
export function OthersNameDialog({ id, saved, onClose }: { id: string; saved: string | undefined; onClose(): void }) {
  const { t } = useT();
  const others = t("meet.others");
  const [name, setName] = useState(saved ?? "");
  const [failed, setFailed] = useState(false);
  const next = nameToSave(name, saved, others);
  const save = () => {
    if (next === null) return;
    setFailed(false);
    void meetings()
      .setOthersName(id, next)
      .catch(() => false)
      .then((ok) => (ok ? onClose() : setFailed(true)));
  };
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={t("meet.page.renameWho", { name: saved ?? others })}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={next === null} onClick={save}>
            {t("meet.save")}
          </Button>
        </>
      }
    >
      <TextInput
        label={t("meet.page.name")}
        hint={t("meet.page.onlyHere")}
        error={failed ? t("meet.page.nameFailed") : undefined}
        placeholder={others}
        value={name}
        maxLength={MAX_OTHERS_NAME}
        dir="auto"
        data-autofocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && save()}
      />
    </MeetingDialog>
  );
}
