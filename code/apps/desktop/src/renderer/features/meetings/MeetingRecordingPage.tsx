import { Button, Icon } from "@speakkit/ui";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { meetingTime } from "./date";
import { dayName, libraryId } from "./list-model";
import type { Feedback } from "./MeetingFeedback";
import { type NotesDraft, notesDraft } from "./notes-draft";
import { Confirm } from "./parts";
import { RecordingNotes } from "./RecordingNotes";
import { type Recording, RecordingStrip } from "./RecordingStrip";
import { RecordingTitle } from "./RecordingTitle";
import { useMeeting, useMeetingLoaded, useWarnings } from "./useMeeting";
import { WARNING_TEXT } from "./warnings";
import "./meeting-recording.css";

export interface MeetingRecordingPageProps {
  /** Back to the list; the recording goes on. */
  onBack(): void;
  /** The recording ended and is now this meeting of the library. */
  onStopped(id: string): void;
  /** There is no recording to show: it was deleted, or it ended with a problem. */
  onGone(): void;
  /** Shows a notice that outlives this page. */
  say(note: Feedback): void;
}

/** The line under the title: when it started, or the newest warning in the same place, so nothing below moves. */
function UnderTitle({ startedAt }: { startedAt: number }) {
  const lang = useT();
  const { t, locale } = lang;
  const warning = useWarnings()[0];
  const text = warning ? t(WARNING_TEXT[warning.kind]) : "";
  return (
    <div className="meet-rec__line">
      {warning ? (
        <p className="meet-rec__warning" title={text}>
          <Icon name="alert-triangle" size={16} />
          <span>{text}</span>
        </p>
      ) : (
        <p>{t("meet.rec.started", { day: dayName(startedAt, Date.now(), lang), time: meetingTime(locale, startedAt) })}</p>
      )}
      <span className="meet-sr" role="status">
        {text}
      </span>
    </div>
  );
}

function Body({ s, live, draft, onDelete }: { s: Recording; live: boolean; draft: NotesDraft; onDelete(): void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  // Once per recording (see the key): the start does not move while the time counts.
  const [startedAt] = useState(() => Date.now() - s.elapsedMs);
  useEffect(() => {
    // Also when it was stopped from the tray, or by the time limit.
    if (!live) draft.flush();
  }, [live, draft]);
  return (
    <>
      <RecordingTitle id={s.meetingId} title={s.title} />
      <UnderTitle startedAt={startedAt} />
      <div className="meet-rec__tray">
        <div className="meet-rec__card">
          <RecordingStrip
            s={s}
            live={live}
            onStop={() => {
              draft.flush();
              void meetings().stop();
            }}
          />
          <RecordingNotes draft={draft} />
        </div>
        <footer className="meet-rec__foot">
          <span>{t("meet.rec.after")}</span>
          <Button variant="ghost" size="sm" className="meet-danger-text" disabled={!live} onClick={() => setAsking(true)}>
            {t("meet.stopDelete")}
          </Button>
        </footer>
      </div>
      {asking && live ? (
        <Confirm
          title={t("meet.stopDeleteTitle")}
          body={t(draft.text.trim() ? "meet.stopDeleteNotes" : "meet.stopDeleteBody")}
          action={t("meet.delete")}
          cancel={t("meet.keepRecording")}
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            onDelete();
          }}
        />
      ) : null}
    </>
  );
}

const never = () => () => {};

/** The recording page: the notes fill it, a strip holds time, levels and Stop. After Stop it stays until the notes are saved, then the meeting's page takes its place. */
export function MeetingRecordingPage({ onBack, onStopped, onGone, say }: MeetingRecordingPageProps) {
  const { t } = useT();
  const s = useMeeting();
  const loaded = useMeetingLoaded();
  /** The recording as it was last seen: it still stands here while it ends. */
  const [shown, setShown] = useState<Recording | null>(null);
  if (s.state === "recording" && s !== shown) setShown(s);
  const deleted = useRef(false);
  const draft = shown ? notesDraft(shown.meetingId) : null;
  const settled = useSyncExternalStore(draft?.subscribe ?? never, () => draft?.settled ?? true);
  const saved = s.state === "idle" ? s.saved?.meeting.id : undefined;
  const over = loaded && settled && (s.state === "idle" || s.state === "failed");
  const leave = useEffectEvent(() => (saved && !deleted.current ? onStopped(libraryId(saved)) : onGone()));
  useEffect(() => {
    if (!over) return;
    if (!saved) return leave();
    // "idle" comes before the library has the meeting. Main answers this once it is there, so its page finds it.
    let live = true;
    const go = () => {
      if (live) leave();
    };
    void meetings().typedNotes(saved).then(go, go);
    return () => {
      live = false;
    };
  }, [over, saved]);
  return (
    <div className="meet-rec" data-testid="meeting-recording">
      <Button variant="ghost" size="sm" iconLeft="chevron-left" className="meet-rec__back" onClick={onBack}>
        {t("meet.back")}
      </Button>
      {shown && draft ? (
        <Body
          key={shown.meetingId}
          s={shown}
          live={s.state === "recording"}
          draft={draft}
          onDelete={() => {
            deleted.current = true;
            void meetings()
              .stopAndDelete()
              .catch(() => "no" as const)
              .then((erased) => {
                // A recording that is still there keeps its notes, and the draft goes on saving them.
                if (erased !== "no") draft.drop();
                if (erased !== "yes") say({ kind: "deleted", erased, title: shown.title });
              });
          }}
        />
      ) : null}
    </div>
  );
}
