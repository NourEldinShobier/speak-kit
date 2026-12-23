import { Button, DropdownMenuItem, DropdownMenuSeparator, Icon, ProgressBar } from "@speakkit/ui";
import { useRef, useState, type ReactNode } from "react";
import type { Meeting,MeetingHit, MeetingLine, MeetingRow, MeetingState, Saved } from "../../../shared/meetings/contract";
import { directionOf } from "../../../shared/i18n";
import { useT } from "../../i18n";
import { RowMenu, useRowMenu, type RowMenuState } from "../row-menu";
import { meetings, timeLabel } from "./api";
import { meetingTime } from "./date";
import { focusLater, recordButton } from "./focus";
import { lengthLabel, libraryId, minutesOf, RECORDING_VIEW, whenLabel } from "./list-model";
import { ExportKindDialog, type Feedback } from "./MeetingFeedback";
import { ViewDialogs, type Asking } from "./MeetingViewDialogs";
import { Marks } from "./Marks";
import { Confirm, OverWindow } from "./parts";

/** The row that takes the focus when this one goes away: the next, else the one before, else "Record a meeting". */
function neighbour(id: string): () => HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>("[data-meeting-row]")];
  const at = all.findIndex((el) => el.dataset.meetingRow === id);
  const next = all[at + 1] ?? all[at - 1];
  return () => (next?.isConnected ? next : recordButton());
}

interface ShellProps {
  id: string;
  title: string;
  /** The title with its search marks. */
  heading?: ReactNode;
  sub?: ReactNode;
  tile?: "recording" | "failed";
  /** What a screen reader hears for the whole row. */
  label: string;
  onOpen(): void;
  menu?: RowMenuState;
  /** Matching lines of a search, under the title. */
  lines?: ReactNode;
  children?: ReactNode;
}

/** One row. The first button covers all of it, so a click anywhere opens the meeting; the other controls lie above it. */
function Shell({ id, title, heading, sub, tile, label, onOpen, menu, lines, children }: ShellProps) {
  return (
    <li className="mtg-row" data-testid="meeting-row" data-tile={tile} data-lines={lines ? "" : undefined} {...menu?.rowProps}>
      <button type="button" className="mtg-row__main" data-meeting-row={id} aria-label={label} title={title} onClick={onOpen} />
      <span className="mtg-row__tile" aria-hidden="true">
        {tile === "recording" ? <i /> : <Icon name={tile === "failed" ? "alert-circle" : "users"} size={18} />}
      </span>
      <span className="mtg-row__text" aria-hidden="true">
        <span className="mtg-row__title" dir="auto">
          {heading ?? title}
        </span>
        {sub ? (
          <span className="mtg-row__sub" dir="auto">
            {sub}
          </span>
        ) : null}
      </span>
      {children}
      {lines}
    </li>
  );
}

/** The long sentence, and the short one the narrow window has room for. */
const Fit = ({ long, short }: { long: string; short: string }) => (
  <>
    <span className="mtg-wide">{long}</span>
    <span className="mtg-narrow">{short}</span>
  </>
);

export function RecordingRow({ state, onOpen }: { state: Extract<MeetingState, { state: "recording" }>; onOpen(id: string): void }) {
  const { t } = useT();
  const now = t("meet.recordingNow", { time: timeLabel(state.elapsedMs) });
  const open = () => onOpen(RECORDING_VIEW);
  return (
    <Shell id={RECORDING_VIEW} title={state.title} sub={now} tile="recording" label={`${state.title}, ${now}`} onOpen={open}>
      <Button variant="primary" className="mtg-row__back" onClick={open}>
        {t("meet.backToRecording")}
      </Button>
    </Shell>
  );
}

/** Recover and Discard for a recording that did not reach the library, with the question before Discard. `onDiscarded`: it is gone, or goes at the next start. */
export function useUnfinishedActions(meeting: Meeting, { onChanged, onDiscarded, say }: { onChanged(): void; onDiscarded(): void; say(note: Feedback): void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const recover = () => {
    setBusy(true);
    setFailed(false);
    void meetings()
      .recover(meeting.id)
      .then((r) => setFailed(!r.ok))
      .catch(() => setFailed(true))
      .finally(() => (setBusy(false), onChanged()));
  };
  const n = minutesOf(meeting.durationMs);
  const discard = () => {
    setAsking(false);
    void meetings()
      .discard(meeting.id)
      .catch(() => "no" as const)
      .then((erased) => {
        onChanged();
        if (erased !== "yes") say({ kind: "deleted", erased, title: meeting.title });
        if (erased !== "no") onDiscarded();
      });
  };
  return {
    failed,
    buttons: (
      <>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(true)}>
          {t("meet.discard")}
        </Button>
        <Button size="sm" iconLeft="refresh" loading={busy} onClick={recover}>
          {t("meet.recover")}
        </Button>
      </>
    ),
    question: asking ? <Confirm title={t("meet.discardTitle")} body={t(meeting.typedNotes ? "meet.discardNotes" : "meet.discardBody", { n })} action={t("meet.discard")} onClose={() => setAsking(false)} onConfirm={discard} /> : null,
  };
}

export function UnfinishedRow({ meeting, onOpen, onChanged, say }: { meeting: Meeting; onOpen(id: string): void; onChanged(): void; say(note: Feedback): void }) {
  const { t } = useT();
  const id = libraryId(meeting.id);
  const next = useRef<() => HTMLElement | null>(recordButton);
  const act = useUnfinishedActions(meeting, { onChanged, onDiscarded: () => focusLater(() => next.current()), say });
  const n = minutesOf(meeting.durationMs);
  const long = t(meeting.typedNotes ? "meet.unfinishedNotes" : "meet.unfinished", { n });
  const short = t(meeting.typedNotes ? "meet.unfinishedNotesShort" : "meet.unfinishedShort", { n });
  const error = act.failed ? t("meet.recoverFailed") : null;
  return (
    <Shell id={id} title={meeting.title} sub={error ? <span className="mtg-row__error">{error}</span> : <Fit long={long} short={short} />} label={`${meeting.title}, ${long}`} onOpen={() => onOpen(id)}>
      {error ? (
        <span role="alert" className="mtg-sr">
          {error}
        </span>
      ) : null}
      <span className="mtg-row__buttons" onFocus={() => (next.current = neighbour(id))}>
        {act.buttons}
      </span>
      {act.question && <OverWindow>{act.question}</OverWindow>}
    </Shell>
  );
}

interface RowProps<T> {
  row: T;
  now: number;
  onOpen(id: string): void;
  say(note: Feedback): void;
}

/** The "..." of a past meeting, with the questions and dialogs its items open. */
function useMeetingMenu({ row, onOpen, say }: Omit<RowProps<MeetingRow>, "now">) {
  const { t } = useT();
  const menu = useRowMenu();
  const [asking, setAsking] = useState<Asking | "export">(null);
  const next = useRef<() => HTMLElement | null>(recordButton);
  const { id, title } = row;
  const ready = row.state === "ready";
  const making = row.state === "making" || row.state === "waiting";
  const report = (saved: Saved) => (saved.ok || !saved.canceled) && say({ kind: "saved", saved, title });
  const copy = () => void window.speakkitTranscripts.copyText(id, { from: 0, to: Number.MAX_SAFE_INTEGER }).then((ok) => ok && say({ kind: "copied", title }));
  const askDelete = () => {
    next.current = neighbour(id);
    setAsking("delete");
  };
  const items = (
    <RowMenu menu={menu} label={t("meet.more", { title })}>
      <DropdownMenuItem icon="book-2" onSelect={() => onOpen(id)}>
        {t("meet.open")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="pencil" onSelect={() => setAsking("rename")}>
        {t("meet.rename")}
      </DropdownMenuItem>
      {ready ? (
        <>
          <DropdownMenuItem icon="copy" onSelect={copy}>
            {t("meet.copyText")}
          </DropdownMenuItem>
          <DropdownMenuItem icon="file-text" onSelect={() => setAsking("export")}>
            {t("meet.export")}
          </DropdownMenuItem>
        </>
      ) : null}
      {row.hasAudio && !making ? (
        <DropdownMenuItem icon="download" onSelect={() => void meetings().saveAudio(id).then(report)}>
          {t("meet.saveAudio")}
        </DropdownMenuItem>
      ) : null}
      {row.hasAudio && ready ? (
        <DropdownMenuItem icon="volume" onSelect={() => setAsking("audio")}>
          {t("meet.deleteAudio")}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuItem icon="trash" destructive onSelect={askDelete}>
        {t(making ? "meet.cancelDelete" : "meet.delete")}
      </DropdownMenuItem>
    </RowMenu>
  );
  const close = () => setAsking(null);
  const dialogs =
    asking === "export" ? (
      <ExportKindDialog onClose={close} onPick={(kind) => (close(), void meetings().saveTranscript(id, kind, { you: t("meet.you"), others: t("meet.others") }).then(report))} />
    ) : (
      <ViewDialogs doc={{ id, title, hasNotes: row.hasTypedNotes }} asking={asking} onClose={close} onDeleted={() => (close(), focusLater(() => next.current()))} />
    );
  return { menu, items, dialogs: asking && <OverWindow>{dialogs}</OverWindow> };
}

function useStateText(row: MeetingRow): { long: string; short: string } {
  const { t } = useT();
  const one = (s: string) => ({ long: s, short: s });
  if (row.state === "waiting") return one(t("meet.waiting"));
  if (row.state === "making") return one(t("meet.making"));
  if (row.state === "failed") return { long: t("meet.failed"), short: t("meet.failedShort") };
  if (!row.preview) return one(t("meet.noWords"));
  return one(row.preview.from === "notes" ? row.preview.text : t("meet.quote", { text: row.preview.text }));
}

function Progress({ row }: { row: MeetingRow }) {
  const { t } = useT();
  const percent = Math.floor(100 * row.progress);
  return (
    <span className="mtg-row__progress">
      <ProgressBar value={percent} label={t("meet.making")} />
      <span dir="ltr">{percent}%</span>
    </span>
  );
}

const Retry = ({ id }: { id: string }) => {
  const { t } = useT();
  return (
    <Button size="sm" iconLeft="refresh" onClick={() => void window.speakkitTranscripts.resume(id)}>
      {t("meet.retry")}
    </Button>
  );
};

/** A past meeting: ready, waiting, its text being made, or failed. */
export function PastRow({ row, onOpen, say }: Omit<RowProps<MeetingRow>, "now">) {
  const { t, locale } = useT();
  const m = useMeetingMenu({ row, onOpen, say });
  const text = useStateText(row);
  const length = lengthLabel(row.durationSec, t);
  const time = meetingTime(locale, row.startedAt);
  const failed = row.state === "failed";
  return (
    <Shell id={row.id} title={row.title} sub={<Fit {...text} />} {...(failed && { tile: "failed" as const })} label={[row.title, text.long, length, time].join(", ")} onOpen={() => onOpen(row.id)} menu={m.menu}>
      {row.state === "making" ? <Progress row={row} /> : null}
      {failed ? <Retry id={row.id} /> : null}
      <span className="mtg-row__len" aria-hidden="true">
        {length}
      </span>
      <time className="mtg-row__time" aria-hidden="true">
        {time}
      </time>
      {m.items}
      {m.dialogs}
    </Shell>
  );
}

/** Who said a line, and its time. The comma between them goes away with the end of a name that is cut; from right to left it would land on the wrong side of a Latin name, so there it stays with the time. */
function useSource(row: MeetingHit): (line: MeetingLine) => { name: string; who: string; at: string } {
  const { t, locale } = useT();
  const rtl = directionOf(locale) === "rtl";
  return (line) => {
    const name = line.source === "notes" ? t("meet.yourNotes") : line.source === "you" ? t("meet.you") : (row.othersName ?? t("meet.others"));
    if (line.source === "notes" || line.at === undefined) return { name, who: name, at: "" };
    const time = timeLabel(line.at * 1000);
    return rtl ? { name, who: name, at: `, ${time}` } : { name, who: `${name},`, at: ` ${time}` };
  };
}

/** A search result: the title, and up to two matching lines under it. */
export function HitRow({ row, now, onOpen, say }: RowProps<MeetingHit>) {
  const lang = useT();
  const { t } = lang;
  const m = useMeetingMenu({ row, onOpen, say });
  const source = useSource(row);
  const length = lengthLabel(row.durationSec, t);
  const when = whenLabel(row.startedAt, now, lang);
  const lines = row.lines.length ? (
    <span className="mtg-hits" aria-hidden="true">
      {row.lines.map((l) => (
        <span key={`${l.source}-${l.index}`} className="mtg-hit">
          {/* Takes the mouse, for the tooltip with the whole name, so it opens the meeting itself. */}
          <span className="mtg-hit__from" title={source(l).name} onClick={() => onOpen(row.id)}>
            <span dir="auto">{source(l).who}</span>
            <time>{source(l).at}</time>
          </span>
          <span className="mtg-hit__text" dir="auto">
            <Marks text={l.text} marks={l.marks} />
          </span>
        </span>
      ))}
      {row.more > 0 ? <span className="mtg-hits__more">{t("meet.moreLines", { n: row.more })}</span> : null}
    </span>
  ) : null;
  const label = [row.title, ...row.lines.map((l) => `${source(l).who}${source(l).at}: ${l.text}`), length, when].join(", ");
  return (
    <Shell id={row.id} title={row.title} heading={<Marks text={row.title} marks={row.titleMarks} />} label={label} onOpen={() => onOpen(row.id)} menu={m.menu} lines={lines}>
      <span className="mtg-row__len" aria-hidden="true">
        {length}
      </span>
      <time className="mtg-row__when" aria-hidden="true">
        {when}
      </time>
      {m.items}
      {m.dialogs}
    </Shell>
  );
}
