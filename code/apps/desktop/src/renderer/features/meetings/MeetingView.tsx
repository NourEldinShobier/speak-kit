import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, IconButton } from "@speakkit/ui";
import type { Detail } from "@speakkit/transcripts";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ExportKind, Saved } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { focusLater, recordButton } from "./focus";
import { KeepAudioDialog, ViewDialogs, type Asking } from "./MeetingViewDialogs";
import { MeetingToast } from "./parts";
import { TranscriptLines } from "./TranscriptLines";
import { useMeetingAudio } from "./useMeetingAudio";

function useDetail(id: string) {
  // undefined while loading, null when there is no such meeting.
  const [doc, setDoc] = useState<Detail | null | undefined>(undefined);
  const reload = useCallback(() => void window.speakkitTranscripts.get(id).then((d) => setDoc(d ?? null)), [id]);
  useEffect(() => {
    reload();
    return window.speakkitTranscripts.onPush(reload);
  }, [reload]);
  return { doc, reload };
}

type Note = { kind: "copied" } | { kind: "saved"; saved: Saved };

/** The transcript of one meeting, with You and Others. */
export function MeetingView({ id, onBack }: { id: string; onBack(): void }) {
  const { t, locale } = useT();
  const { doc, reload } = useDetail(id);
  const audio = useMeetingAudio(id);
  const [asking, setAsking] = useState<Asking>(null);
  const [later, setLater] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const gone = doc === null;
  const back = useEffectEvent(onBack);
  useEffect(() => {
    if (gone) back();
  }, [gone]);
  const more = useRef<HTMLSpanElement>(null);
  if (!doc) return null;

  const copy = () => void window.speakkitTranscripts.copyText(id, { from: 0, to: Number.MAX_SAFE_INTEGER }).then((ok) => ok && setNote({ kind: "copied" }));
  const report = (saved: Saved) => (saved.ok || !saved.canceled) && setNote({ kind: "saved", saved });
  const save = (kind: ExportKind) => void meetings().saveTranscript(id, kind, { you: t("meet.you"), others: t("meet.others") }).then(report);
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(doc.createdAt);

  return (
    <div className="meet-view">
      <Button variant="ghost" size="sm" iconLeft="chevron-left" className="meet-view__back" onClick={onBack}>
        {t("meet.back")}
      </Button>
      <header className="meet-view__head">
        <div>
          <h1 dir="auto">{doc.title}</h1>
          <p>{t("meet.meta", { date, minutes: Math.max(1, Math.round(doc.durationSec / 60)) })}</p>
        </div>
        <div className="meet-view__actions">
          <Button iconLeft="copy" onClick={copy}>
            {t("meet.copyText")}
          </Button>
          <DropdownMenu trigger={<Button iconLeft="download">{t("meet.export")}</Button>}>
            <DropdownMenuItem icon="copy" onSelect={copy}>
              {t("meet.copyText")}
            </DropdownMenuItem>
            <DropdownMenuItem icon="file-text" onSelect={() => save("txt")}>{t("meet.asTxt")}</DropdownMenuItem>
            <DropdownMenuItem icon="file-text" onSelect={() => save("md")}>{t("meet.asMd")}</DropdownMenuItem>
          </DropdownMenu>
          <span ref={more}>
          <DropdownMenu trigger={<IconButton name="dots" variant="secondary" size={36} className="meet-view__more" label={t("meet.more", { title: doc.title })} />}>
            {doc.audioBytes > 0 ? (
              <>
                <DropdownMenuItem icon={audio.playing ? "player-stop" : "player-play"} onSelect={audio.playing ? audio.stop : audio.play}>
                  {t(audio.playing ? "meet.stop" : "meet.play")}
                </DropdownMenuItem>
                <DropdownMenuItem icon="download" onSelect={() => void meetings().saveAudio(id).then(report)}>
                  {t("meet.saveAudio")}
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuItem icon="pencil" onSelect={() => setAsking("rename")}>
              {t("meet.rename")}
            </DropdownMenuItem>
            {doc.audioBytes > 0 ? (
              <DropdownMenuItem icon="volume" onSelect={() => setAsking("audio")}>
                {t("meet.deleteAudio")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem icon="trash" destructive onSelect={() => setAsking("delete")}>
              {t("meet.delete")}
            </DropdownMenuItem>
          </DropdownMenu>
          </span>
        </div>
      </header>
      <TranscriptLines id={id} segments={doc.segments} onSaved={reload} />
      {doc.askAudio && !later ? <KeepAudioDialog id={id} bytes={doc.audioBytes} onClose={() => (setLater(true), reload(), focusLater(() => more.current?.querySelector("button")))} /> : null}
      <ViewDialogs
        doc={doc}
        asking={asking}
        onClose={() => (setAsking(null), reload())}
        onDeleted={() => {
          audio.stop();
          onBack();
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
