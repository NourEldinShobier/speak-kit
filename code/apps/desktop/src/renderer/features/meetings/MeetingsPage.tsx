import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RECORDING_VIEW } from "./list-model";
import { FeedbackToast, type Feedback } from "./MeetingFeedback";
import { MeetingPage } from "./MeetingPage";
import { MeetingRecordingPage } from "./MeetingRecordingPage";
import { MeetingsList } from "./MeetingsList";
import { RecordDialogs } from "./RecordMeetingButton";
import { useMeetingRows, useMeetingSearch, useUnfinished } from "./useMeetingRows";
import "./meetings-page.css";

export interface MeetingsPageProps {
  /** Nothing: the list. RECORDING_VIEW: the running recording. Else the library id of a meeting. */
  view?: string | undefined;
  /** Goes to a view, or to the list. */
  go(view?: string): void;
  /** Puts another view (or the list) in place of one that no longer exists, also in the back and forward history. */
  swap(from: string, to?: string): void;
  /** Goes to where the speech model is downloaded. */
  onDownloadModel(): void;
}

const panel = () => document.querySelector<HTMLElement>(".sk-main");

/** Leaving the list for a meeting and coming back shows it as it was: same scroll position, focus on that row. */
function useListPlace(view: string | undefined) {
  const left = useRef<{ top: number; id: string } | null>(null);
  useLayoutEffect(() => {
    const main = panel();
    if (!main) return;
    if (view) {
      main.scrollTop = 0;
      return;
    }
    const at = left.current;
    left.current = null;
    if (!at) return;
    main.scrollTop = at.top;
    main.querySelector<HTMLElement>(`[data-meeting-row="${CSS.escape(at.id)}"]`)?.focus({ preventScroll: true });
  }, [view]);
  return (id: string) => void (left.current = { top: panel()?.scrollTop ?? 0, id });
}

/** The Meetings route: the list, the recording page and the page of one meeting. */
export function MeetingsPage({ view, go, swap, onDownloadModel }: MeetingsPageProps) {
  const rows = useMeetingRows();
  const unfinished = useUnfinished();
  const [query, setQuery] = useState("");
  const found = useMeetingSearch(query, rows);
  const [note, setNote] = useState<Feedback | null>(null);
  const leave = useListPlace(view);
  const meeting = view && view !== RECORDING_VIEW ? view : null;
  useEffect(() => {
    if (!meeting) return;
    const onPress = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key !== "ArrowLeft") return;
      e.preventDefault();
      go();
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, [meeting, go]);
  const open = (id: string) => (leave(id), go(id));
  return (
    <>
      {meeting ? <MeetingPage key={meeting} id={meeting} onBack={() => go()} onGone={() => swap(meeting)} say={setNote} /> : null}
      {view === RECORDING_VIEW ? <MeetingRecordingPage onBack={() => go()} onStopped={(id) => swap(RECORDING_VIEW, id)} onGone={() => swap(RECORDING_VIEW)} say={setNote} /> : null}
      {view ? null : <MeetingsList rows={rows} unfinished={unfinished} query={query} setQuery={setQuery} found={found} onOpen={open} say={setNote} />}
      <RecordDialogs onRecording={() => go(RECORDING_VIEW)} onDownloadModel={onDownloadModel} />
      {note ? <FeedbackToast note={note} onClose={() => setNote(null)} /> : null}
    </>
  );
}
