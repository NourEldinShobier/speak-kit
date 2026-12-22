import { Button, DropdownMenuItem, Icon, ProgressBar } from "@speakkit/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Meeting } from "../../../shared/meetings/contract";
import type { Row } from "@speakkit/transcripts";
import { useT } from "../../i18n";
import "../library/library.css";
import { dayLabel } from "../library/model";
import { meetings, timeLabel } from "./api";
import { Confirm } from "./parts";
import { useMeeting } from "./useMeeting";
import { RowMenu, useRowMenu, type RowMenuState } from "../row-menu";

/** Recordings that did not reach the library; fetched again when the recording state changes. */
export function useUnfinished() {
  const phase = useMeeting().state;
  const [list, setList] = useState<Meeting[]>([]);
  const reload = useCallback(() => void meetings().listUnfinished().then(setList), []);
  useEffect(reload, [reload, phase]);
  return { list, reload };
}

function Shell({ title, sub, day, onOpen, menu, children }: { title: string; sub: ReactNode; day?: string; onOpen?: (() => void) | undefined; menu?: RowMenuState; children: ReactNode }) {
  const inner = (
    <>
      <span className="lib-row__tile">
        <Icon name="users" size={18} />
      </span>
      <span className="lib-row__text">
        <span className="lib-row__title" dir="auto">
          {title}
        </span>
        <span className="lib-row__sub">
          {sub}
          {day ? <span className="lib-row__subday">, {day}</span> : null}
        </span>
      </span>
    </>
  );
  return (
    <li className="lib-row meet-row" data-testid="meeting-row" {...menu?.rowProps}>
      {onOpen ? (
        <button type="button" className="lib-row__main" onClick={onOpen}>
          {inner}
        </button>
      ) : (
        <span className="lib-row__main">{inner}</span>
      )}
      {children}
    </li>
  );
}

export function UnfinishedRow({ meeting, onChanged }: { meeting: Meeting; onChanged(): void }) {
  const { t, locale } = useT();
  const [confirm, setConfirm] = useState(false);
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
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(meeting.startedAt);
  return (
    <Shell title={meeting.title} sub={failed ? <span role="alert" className="meet-row__error">{t("meet.recoverFailed")}</span> : t("meet.unfinished", { time })}>
      <Button size="sm" disabled={busy} onClick={() => setConfirm(true)}>
        {t("meet.discard")}
      </Button>
      <Button size="sm" iconLeft="refresh" loading={busy} onClick={recover}>
        {t("meet.recover")}
      </Button>
      {confirm ? <Confirm title={t("meet.discardTitle")} body={t("meet.discardBody")} action={t("meet.discard")} onClose={() => setConfirm(false)} onConfirm={() => (setConfirm(false), void meetings().discard(meeting.id).then(onChanged))} /> : null}
    </Shell>
  );
}

/** A meeting of the transcripts library: queued or transcribing, failed, or finished. */
export function MeetingRow({ row, onOpen }: { row: Row; onOpen(id: string): void }) {
  const lang = useT();
  const { t } = lang;
  const [confirm, setConfirm] = useState(false);
  const menu = useRowMenu();
  const day = dayLabel(row.createdAt, Date.now(), lang);
  const busy = row.status === "queued" || row.status === "transcribing";
  const failed = !busy && row.status !== "done";
  const percent = row.chunksTotal ? Math.floor((100 * row.chunksDone) / row.chunksTotal) : 0;
  return (
    <Shell title={row.title} sub={t(busy ? "meet.transcribing" : failed ? "meet.failed" : "meet.recorded")} onOpen={failed ? undefined : () => onOpen(row.id)} menu={menu} day={day}>
      {busy ? (
        <span className="meet-row__progress">
          <ProgressBar value={percent} thin label={t("meet.transcribing")} />
          <span>{percent}%</span>
        </span>
      ) : null}
      {failed ? (
        <Button size="sm" iconLeft="refresh" onClick={() => void window.speakkitTranscripts.resume(row.id)}>
          {t("meet.retry")}
        </Button>
      ) : null}
      <span className="lib-row__len">{timeLabel(row.durationSec * 1000)}</span>
      <span className="lib-row__day">{day}</span>
      <RowMenu menu={menu} label={t("meet.more", { title: row.title })}>
        {failed ? null : (
          <DropdownMenuItem icon="external-link" onSelect={() => onOpen(row.id)}>
            {t("meet.open")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem icon="trash" destructive onSelect={() => setConfirm(true)}>
          {t(busy ? "meet.cancelDelete" : "meet.delete")}
        </DropdownMenuItem>
      </RowMenu>
      {confirm ? <Confirm title={t("meet.deleteTitle")} body={t("meet.deleteBody")} action={t("meet.delete")} onClose={() => setConfirm(false)} onConfirm={() => (setConfirm(false), void window.speakkitTranscripts.remove(row.id))} /> : null}
    </Shell>
  );
}
