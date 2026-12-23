import { Button, Icon, Popover } from "@speakkit/ui";
import { useEffect, useState } from "react";
import type { MeetingState } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings, timeLabel } from "./api";
import { Confirm, LevelMeters } from "./parts";
import { RecordingToasts } from "./RecordingToasts";
import { recordingDevices, setPopoverOpen,useMeeting, useMeetingLevels, usePopoverOpen } from "./useMeeting";

type Recording = Extract<MeetingState, { state: "recording" }>;
const CHANGED_MS = 6000;

function useWarning(s: Recording) {
  const [changed, setChanged] = useState(false);
  const reopened = s.reopened.you;
  useEffect(() => {
    if (!reopened) return;
    setChanged(true);
    const timer = setTimeout(() => setChanged(false), CHANGED_MS);
    return () => clearTimeout(timer);
  }, [reopened]);
  if (s.capWarning) return "meet.capSoon" as const;
  if (changed) return "meet.micChanged" as const;
  if (s.silent.others) return "meet.noOthers" as const;
  return s.silent.you ? ("meet.noYou" as const) : null;
}

function Meters() {
  const s = useMeeting();
  return <LevelMeters levels={useMeetingLevels()} devices={(s.state === "recording" ? s.devices : undefined) ?? recordingDevices()} />;
}

function Chip({ s }: { s: Recording }) {
  const { t } = useT();
  const open = usePopoverOpen();
  const warning = useWarning(s);
  const [confirm, setConfirm] = useState(false);
  const time = timeLabel(s.elapsedMs);
  const stop = () => {
    setPopoverOpen(false);
    void meetings().stop();
  };
  return (
    <div className={`meet-chip${warning ? " meet-chip--warn" : ""}`}>
      <Popover
        open={open}
        onOpenChange={setPopoverOpen}
        title={s.title}
        hideTitle
        align="end"
        width={300}
        trigger={(p) => (
          <button type="button" className="meet-chip__main" aria-label={t("meet.recording", { time })} {...p}>
            <span className="meet-chip__dot" />
            {warning ? <Icon name="alert-triangle" size={16} /> : null}
            <span className="meet-chip__time">{warning ? time : t("meet.recording", { time })}</span>
          </button>
        )}
      >
        <div className="meet-pop">
          <div className="meet-pop__head">
            <strong dir="auto">{s.title}</strong>
            <span>{time}</span>
          </div>
          <Meters />
          <p className="meet-hint">{t("meet.paused")}</p>
          <Button variant="danger" iconLeft="player-stop" className="meet-wide" onClick={stop}>
            {t("meet.stopRecording")}
          </Button>
          <Button variant="ghost" className="meet-wide meet-danger-text" onClick={() => setConfirm(true)}>
            {t("meet.stopDelete")}
          </Button>
        </div>
      </Popover>
      <button type="button" className="meet-chip__stop" onClick={stop}>
        {t("meet.stop")}
      </button>
      {warning && !open ? (
        <p className="meet-chip__warning" role="status">
          <Icon name="info-circle" size={16} />
          {t(warning)}
        </p>
      ) : null}
      {confirm ? (
        <Confirm
          title={t("meet.discardTitle")}
          body={t("meet.discardBody")}
          action={t("meet.discard")}
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            setPopoverOpen(false);
            void meetings().stopAndDelete();
          }}
        />
      ) : null}
    </div>
  );
}

/** The title bar's recording chip, with the meeting toasts. Mount it once; it renders nothing while idle. */
export function RecordingChip({ onOpenMeeting }: { onOpenMeeting(id: string): void }) {
  const s = useMeeting();
  return (
    <>
      {s.state === "recording" ? <Chip s={s} /> : null}
      <RecordingToasts state={s} onOpenMeeting={onOpenMeeting} />
    </>
  );
}
