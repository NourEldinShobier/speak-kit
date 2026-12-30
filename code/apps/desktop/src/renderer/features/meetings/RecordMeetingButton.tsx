import { Button } from "@speakkit/ui";
import { useEffect, useEffectEvent, useState } from "react";
import { useT } from "../../i18n";
import "./api";
import { focusLater, recordButton } from "./focus";
import { NoticeDialog } from "./NoticeDialog";
import { StartDialog } from "./StartDialog";
import { requestRecord, useMeeting, useMeetingLoaded, useRecordRequest } from "./useMeeting";

const NOTICE_SEEN = "meetings.noticeSeen";

/** "Record a meeting" on the Meetings page: RecordDialogs opens the dialog. */
export function RecordMeetingButton() {
  const { t } = useT();
  return (
    <Button variant="primary" iconLeft="microphone" onClick={() => requestRecord()} data-record-meeting>
      {t("meet.record")}
    </Button>
  );
}

/** The dialogs before a recording, mounted once by the Meetings page: every "Record a meeting" ends here. While one runs, the recording page opens instead. */
export function RecordDialogs({ onRecording, onDownloadModel }: { onRecording(): void; onDownloadModel(): void }) {
  const running = useMeeting().state === "recording";
  const loaded = useMeetingLoaded();
  const [step, setStep] = useState<"notice" | "start" | null>(null);
  const close = () => setStep(null);
  const asked = useRecordRequest();
  const begin = useEffectEvent(() => {
    requestRecord(false);
    if (running) onRecording();
    else setStep(localStorage.getItem(NOTICE_SEEN) ? "start" : "notice");
  });
  useEffect(() => {
    if (asked && loaded) begin();
  }, [asked, loaded]);
  return (
    <>
      {step === "notice" ? (
        <NoticeDialog
          onClose={close}
          onContinue={() => {
            localStorage.setItem(NOTICE_SEEN, "1");
            setStep("start");
          }}
        />
      ) : null}
      {step === "start" ? (
        <StartDialog onClose={() => (close(), focusLater(recordButton))} onStarted={() => (close(), onRecording())} onInfo={() => setStep("notice")} onDownloadModel={onDownloadModel} />
      ) : null}
    </>
  );
}
