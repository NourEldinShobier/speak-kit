import { useState } from "react";
import type { Meeting } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { libraryId, minutesOf } from "./list-model";
import type { Feedback } from "./MeetingFeedback";
import { MeetingHead } from "./MeetingHead";
import { useUnfinishedActions } from "./MeetingListRows";
import { MeetingNotesField } from "./MeetingNotesField";
import { MeetingView } from "./MeetingView";
import { notesDraft } from "./notes-draft";
import { useUnfinished } from "./useMeetingRows";
import { useDraftHasNotes } from "./useNotesDraft";
import "./meeting-page.css";

export interface MeetingPageProps {
  /** The library id. A recording that is not in the library yet opens under the id it will get. */
  id: string;
  /** Back to the list. */
  onBack(): void;
  /** The meeting does not exist (any more): deleted here, or by another window. */
  onGone(): void;
  /** Shows a notice that outlives this page. */
  say(note: Feedback): void;
}

/** A recording that did not reach the library: its notes, Recover and Discard. After Recover the same page shows the meeting. */
function UnfinishedMeeting({ meeting, onBack, onChanged, onGone, say }: { meeting: Meeting; onChanged(): void } & Omit<MeetingPageProps, "id">) {
  const { t } = useT();
  const [draft] = useState(() => notesDraft(meeting.id));
  const hasNotes = useDraftHasNotes(draft);
  const { typedNotes: _, ...bare } = meeting;
  const onDiscarded = () => {
    draft.drop();
    onGone();
  };
  const act = useUnfinishedActions(hasNotes ? { ...bare, typedNotes: draft.text } : bare, { onChanged, onDiscarded, say });
  return (
    <div className="mpage">
      <MeetingHead
        id={meeting.id}
        title={meeting.title}
        sub={act.failed ? <p role="alert">{t("meet.recoverFailed")}</p> : <p>{t(hasNotes ? "meet.unfinishedNotes" : "meet.unfinished", { n: minutesOf(meeting.durationMs) })}</p>}
        actions={act.buttons}
        onBack={onBack}
        onRenamed={onChanged}
      />
      <MeetingNotesField draft={draft} />
      {act.question}
    </div>
  );
}

/** The page of one meeting: in the library, or a recording that did not get there yet. */
export function MeetingPage({ id, onBack, onGone, say }: MeetingPageProps) {
  const { list, reload } = useUnfinished();
  if (!list) return null;
  const left = list.find((m) => libraryId(m.id) === id);
  if (left) return <UnfinishedMeeting meeting={left} onBack={onBack} onChanged={reload} onGone={onGone} say={say} />;
  return <MeetingView id={id} onBack={onBack} onGone={onGone} />;
}
