import { Button, Icon } from "@speakkit/ui";
import { useState } from "react";
import { useT } from "../../i18n";
import { MeetingDialog } from "./parts";

export function NoticeDialog({ onClose, onContinue }: { onClose(): void; onContinue(): void }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={t("meet.before")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" data-autofocus onClick={onContinue}>
            {t("meet.continue")}
          </Button>
        </>
      }
    >
      <p className="meet-lead">{t("meet.tell")}</p>
      <p className="meet-quote">
        <Icon name="message" size={16} />
        <span>“{t("meet.sample")}”</span>
      </p>
      <Button className="meet-wide" iconLeft={copied ? "check" : "copy"} onClick={() => void navigator.clipboard.writeText(t("meet.sample")).then(() => setCopied(true))}>
        {t(copied ? "meet.copied" : "meet.copyMessage")}
      </Button>
      <p className="meet-hint">{t("meet.neverPosts")}</p>
    </MeetingDialog>
  );
}
