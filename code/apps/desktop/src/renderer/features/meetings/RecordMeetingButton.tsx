import { Button } from "@speakkit/ui";
import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import "./api";
import { focusLater, recordButton } from "./focus";
import { NoticeDialog } from "./NoticeDialog";
import { StartDialog } from "./StartDialog";
import { requestRecord, setPopoverOpen, useMeeting, useRecordRequest } from "./useMeeting";

const NOTICE_SEEN = "meetings.noticeSeen";

/** The Library header button: "Record a meeting", or "Show recording" while one runs. */
export function RecordMeetingButton({ onDownloadModel }: { onDownloadModel(): void }) {
  const { t } = useT();
  const running = useMeeting().state === "recording";
  const [step, setStep] = useState<"notice" | "start" | null>(null);
  const close = () => setStep(null);
  const open = () => (running ? setPopoverOpen(true) : setStep(localStorage.getItem(NOTICE_SEEN) ? "start" : "notice"));
  const asked = useRecordRequest();
  useEffect(() => {
    if (!asked) return;
    requestRecord(false);
    open();
  }, [asked]);
  return (
    <>
      <Button iconLeft="microphone" onClick={open} data-record-meeting>
        {t(running ? "meet.showRecording" : "meet.record")}
      </Button>
      {step === "notice" ? (
        <NoticeDialog
          onClose={close}
          onContinue={() => {
            localStorage.setItem(NOTICE_SEEN, "1");
            setStep("start");
          }}
        />
      ) : null}
      {step === "start" ? <StartDialog onClose={() => (close(), focusLater(recordButton))}onInfo={() => setStep("notice")} onDownloadModel={onDownloadModel} /> : null}
    </>
  );
}
