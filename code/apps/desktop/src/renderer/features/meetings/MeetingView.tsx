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

type Words = ReturnType<typeof useT>["t"];

/** Copy, export and save audio, each answering with a toast. */
function noteActions({ id, t, setNote }: { id: string; t: Words; setNote(note: Note): void }) {
  const copy = () => void window.speakkitTranscripts.copyText(id, { from: 0, to: Number.MAX_SAFE_INTEGER }).then((ok) => ok && setNote({ kind: "copied" }));
  const report = (saved: Saved) => (saved.ok || !saved.canceled) && setNote({ kind: "saved", saved });
  const save = (kind: ExportKind) =>
    void meetings()
      .saveTranscript(id, kind, { you: t("meet.you"), others: t("meet.others") })
      .then(report);
  return { copy, report, save };
}

function NoteToasts({ note, title, onClose }: { note: Note | null; title: string; onClose(): void }) {
  const { t } = useT();
  return (
    <>
      {note?.kind === "copied" ? <MeetingToast tone="ok" icon="circle-check" title={t("meet.textCopied")} body={title} onClose={onClose} /> : null}
      {note?.kind === "saved" && note.saved.ok ? (
        <MeetingToast
          tone="ok"
          icon="circle-check"
          title={t("meet.saved", { folder: note.saved.folder })}
          body={note.saved.name}
          onClose={onClose}
          action={{ label: t("meet.showFolder"), onClick: () => void meetings().showSaved() }}
        />
      ) : null}
      {note?.kind === "saved" && !note.saved.ok ? <MeetingToast tone="red" icon="alert-circle" title={t("meet.saveFailed")} body={title} onClose={onClose} /> : null}
    </>
  );
}

interface DialogsProps {
  id: string;
  doc: Detail;
  hasNotes: boolean;
  keep: boolean;
  onKept(): void;
  naming: boolean;
  onNamed(): void;
  asking: Asking;
  onAsked(): void;
  onDeleted(): void;
}

function MeetingDialogs({ id, doc, hasNotes, keep, onKept, naming, onNamed, asking, onAsked, onDeleted }: DialogsProps) {
  return (
    <>
      {keep ? <KeepAudioDialog id={id} bytes={doc.audioBytes} onClose={onKept} /> : null}
      {naming ? <OthersNameDialog id={id} saved={doc.othersName} onClose={onNamed} /> : null}
      <ViewDialogs doc={{ id, title: doc.title, hasNotes }} asking={asking} onClose={onAsked} onDeleted={onDeleted} />
    </>
  );
}

function useFollowedPlay(doc: Detail | null | undefined, audio: ReturnType<typeof usePlayback>) {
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
  return { lines, line, play };
}

interface HeadProps {
  id: string;
  doc: Detail;
  onBack(): void;
  reload(): void;
  onCopy(): void;
  onExport(kind: ExportKind): void;
  report(saved: Saved): void;
  onAsk(asking: Asking): void;
}

function ViewHead({ id, doc, onBack, reload, onCopy, onExport, report, onAsk }: HeadProps) {
  const lang = useT();
  const { t, locale } = lang;
  const began = doc.startedAt ?? doc.createdAt;
  const when = [dayName(began, Date.now(), lang), meetingTime(locale, began), longLength(doc.durationSec, t)].join(listSep(locale));
  return (
    <MeetingHead
      id={id}
      title={doc.title}
      sub={<p>{when}</p>}
      actions={
        <MeetingActions
          title={doc.title}
          state={textState(doc)}
          hasAudio={doc.audioBytes > 0}
          onCopy={onCopy}
          onExport={onExport}
          onSaveAudio={() => void meetings().saveAudio(id).then(report)}
          onAsk={onAsk}
        />
      }
      onBack={onBack}
      onRenamed={reload}
    />
  );
}

/** Calls `onGone` once there is no such meeting. */
function useLeaveWhenGone(gone: boolean, onGone: () => void) {
  const leave = useEffectEvent(onGone);
  useEffect(() => {
    if (gone) leave();
  }, [gone]);
}

interface TextProps {
  id: string;
  doc: Detail;
  others: string;
  audio: ReturnType<typeof usePlayback>;
  follow: ReturnType<typeof useFollowedPlay>;
  reload(): void;
  onRenameOthers(): void;
}

function ViewText({ id, doc, others, audio, follow: { lines, line, play }, reload, onRenameOthers }: TextProps) {
  return (
    <TranscriptSection doc={doc} audio={{ ...audio, play }} others={others} onRenameOthers={onRenameOthers}>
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
  );
}

/** One meeting of the library: its title, your notes and the transcript. */
export function MeetingView({ id, onBack, onGone }: { id: string; onBack(): void; /** There is no such meeting (any more). */ onGone(): void }) {
  const { t } = useT();
  const { doc, reload } = useDetail(id);
  const audio = usePlayback(id, !!doc && doc.audioBytes > 0);
  const [asking, setAsking] = useState<Asking>(null);
  const [later, setLater] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  useLeaveWhenGone(doc === null, onGone);
  const [naming, setNaming] = useState(false);
  const [draft] = useState(() => notesDraft(id));
  const hasNotes = useDraftHasNotes(draft);
  const follow = useFollowedPlay(doc, audio);
  if (!doc) return null;

  const { copy, report, save } = noteActions({ id, t, setNote });
  const others = doc.othersName ?? t("meet.others");
  return (
    <div className="mpage">
      <ViewHead id={id} doc={doc} onBack={onBack} reload={reload} onCopy={copy} onExport={save} report={report} onAsk={setAsking} />
      <MeetingNotesField draft={draft} />
      <ViewText id={id} doc={doc} others={others} audio={audio} follow={follow} reload={reload} onRenameOthers={() => setNaming(true)} />
      <MeetingDialogs
        id={id}
        doc={doc}
        hasNotes={hasNotes}
        keep={!!doc.askAudio && !later}
        onKept={() => (setLater(true), reload(), focusLater(() => document.querySelector<HTMLElement>("[data-meeting-more]")))}
        naming={naming}
        onNamed={() => (setNaming(false), reload(), focusLater(() => document.querySelector<HTMLElement>("[data-rename-others]")))}
        asking={asking}
        onAsked={() => (setAsking(null), reload())}
        onDeleted={() => {
          draft.drop();
          audio.pause();
          onGone();
          focusLater(recordButton);
        }}
      />
      <NoteToasts note={note} title={doc.title} onClose={() => setNote(null)} />
    </div>
  );
}
