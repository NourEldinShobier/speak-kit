import type { Detail } from "@speakkit/transcripts";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ExportKind, Saved } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { listSep } from "../../../shared/i18n";
import { meetings } from "./api";
import { meetingTime } from "./date";
import { focusLater, recordButton } from "./focus";
import { dayName } from "./list-model";
import { MeetingActions } from "./MeetingActions";
import { MeetingHead } from "./MeetingHead";
import { MeetingLines } from "./MeetingLines";
import { MeetingNotesField } from "./MeetingNotesField";
import { KeepAudioDialog, ViewDialogs, type Asking } from "./MeetingViewDialogs";
import { notesDraft } from "./notes-draft";
import { OthersNameDialog } from "./OthersNameDialog";
import { MeetingToast } from "./parts";
import { keepLines, lineAt, longLength, textState } from "./transcript-model";
import { TranscriptSection } from "./TranscriptSection";
import { useFollow } from "./useFollow";
import { useDraftHasNotes } from "./useNotesDraft";
import { usePlayback } from "./usePlayback";

function useDetail(id: string) {
  // undefined while loading, null when there is no such meeting.
  const [doc, setDoc] = useState<Detail | null | undefined>(undefined);
  const asked = useRef(0);
  const shown = useRef(0);
  const reload = useCallback(() => {
    const n = ++asked.current;
    void window.speakkitTranscripts.get(id).then((d) => {
      // Changes come in quick succession, and an older answer can arrive after a newer one.
      if (n < shown.current) return;
      shown.current = n;
      setDoc((old) => (d ? { ...d, segments: keepLines(old?.segments, d.segments) } : null));
    });
  }, [id]);
  useEffect(() => {
    reload();
    return window.speakkitTranscripts.onPush(reload);
  }, [reload]);
  return { doc, reload };
}

type Note = { kind: "copied" } | { kind: "saved"; saved: Saved };

/** One meeting of the library: its title, your notes and the transcript. */
export function MeetingView({ id, onBack, onGone }: { id: string; onBack(): void; /** There is no such meeting (any more). */ onGone(): void }) {
  const lang = useT();
  const { t, locale } = lang;
  const { doc, reload } = useDetail(id);
  const audio = usePlayback(id, !!doc && doc.audioBytes > 0);
  const [asking, setAsking] = useState<Asking>(null);
  const [later, setLater] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const gone = doc === null;
  const leave = useEffectEvent(onGone);
  useEffect(() => {
    if (gone) leave();
  }, [gone]);
  const [naming, setNaming] = useState(false);
  const [draft] = useState(() => notesDraft(id));
  const hasNotes = useDraftHasNotes(draft);
  const lines = useRef<HTMLDivElement>(null);
  const line = doc && (audio.playing || audio.sec > 0) ? lineAt(doc.segments, audio.sec) : -1;
  const follow = useFollow(lines, line, audio.playing);
  const { play: start } = audio;
  const play = useCallback(
    (from?: number) => {
      follow();
      start(from);
    },
    [follow, start],
  );
  if (!doc) return null;

  const copy = () => void window.speakkitTranscripts.copyText(id, { from: 0, to: Number.MAX_SAFE_INTEGER }).then((ok) => ok && setNote({ kind: "copied" }));
  const report = (saved: Saved) => (saved.ok || !saved.canceled) && setNote({ kind: "saved", saved });
  const save = (kind: ExportKind) =>
    void meetings()
      .saveTranscript(id, kind, { you: t("meet.you"), others: t("meet.others") })
      .then(report);
  const others = doc.othersName ?? t("meet.others");
  const began = doc.startedAt ?? doc.createdAt;
  const when = [dayName(began, Date.now(), lang), meetingTime(locale, began), longLength(doc.durationSec, t)].join(listSep(locale));

  return (
    <div className="mpage">
      <MeetingHead
        id={id}
        title={doc.title}
        sub={<p>{when}</p>}
        actions={
          <MeetingActions
            title={doc.title}
            state={textState(doc)}
            hasAudio={doc.audioBytes > 0}
            onCopy={copy}
            onExport={save}
            onSaveAudio={() => void meetings().saveAudio(id).then(report)}
            onAsk={setAsking}
          />
        }
        onBack={onBack}
        onRenamed={reload}
      />
      <MeetingNotesField draft={draft} />
      <TranscriptSection doc={doc} audio={{ ...audio, play }} others={others} onRenameOthers={() => setNaming(true)}>
        <MeetingLines
          ref={lines}
          id={id}
          segments={doc.segments}
          others={others}
          long={doc.durationSec >= 3600}
          line={line}
          playing={audio.playing}
          onPlay={audio.can ? play : undefined}
          onPause={audio.pause}
          onSaved={reload}
        />
      </TranscriptSection>
      {doc.askAudio && !later ? (
        <KeepAudioDialog id={id} bytes={doc.audioBytes} onClose={() => (setLater(true), reload(), focusLater(() => document.querySelector<HTMLElement>("[data-meeting-more]")))} />
      ) : null}
      {naming ? <OthersNameDialog id={id} saved={doc.othersName} onClose={() => (setNaming(false), reload(), focusLater(() => document.querySelector<HTMLElement>("[data-rename-others]")))} /> : null}
      <ViewDialogs
        doc={{ id, title: doc.title, hasNotes }}
        asking={asking}
        onClose={() => (setAsking(null), reload())}
        onDeleted={() => {
          draft.drop();
          audio.pause();
          onGone();
          focusLater(recordButton);
        }}
      />
      {note?.kind === "copied" ? <MeetingToast tone="ok" icon="circle-check" title={t("meet.textCopied")} body={doc.title} onClose={() => setNote(null)} /> : null}
      {note?.kind === "saved" && note.saved.ok ? (
        <MeetingToast
          tone="ok"
          icon="circle-check"
          title={t("meet.saved", { folder: note.saved.folder })}
          body={note.saved.name}
          onClose={() => setNote(null)}
          action={{ label: t("meet.showFolder"), onClick: () => void meetings().showSaved() }}
        />
      ) : null}
      {note?.kind === "saved" && !note.saved.ok ? <MeetingToast tone="red" icon="alert-circle" title={t("meet.saveFailed")} body={doc.title} onClose={() => setNote(null)} /> : null}
    </div>
  );
}
