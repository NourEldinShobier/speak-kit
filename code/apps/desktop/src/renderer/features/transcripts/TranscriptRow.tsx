import type { Row } from "@speakkit/transcripts/pure";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import { Button, Chip, DropdownMenuItem, Icon, IconButton, ProgressBar } from "@speakkit/ui";
import { ContextMenuOnly, useRowMenu } from "../row-menu/RowMenu";
import { Marked } from "./Marked";
import { dateText, lengthText, progressOf, removedText } from "./model";

interface RowProps {
  row: Row;
  now: number;
  /** The words typed in the search, to mark in the snippet. */
  query?: string;
  onOpen(): void;
  onDelete(): void;
  onCancel(): void;
  onResume(): void;
}

type Kind = "done" | "live" | "stopped";

const kindOf = (r: Row): Kind => {
  if (r.status === "done") return "done";
  if (r.status === "queued" || r.status === "transcribing") return "live";
  return "stopped";
};

function Meta({ row }: { row: Row }) {
  return (
    <span className="tr-row__sub">
      <Chip>{at("trs.imported")}</Chip>
      {row.notesState === "writing" ? <Chip>{at("trs.writingNotes")}</Chip> : null}
      {row.sourceName ? <span>{row.sourceName}</span> : null}
    </span>
  );
}

function Running({ row, onCancel }: { row: Row; onCancel(): void }) {
  const p = progressOf(row)!;
  return (
    <div className="tr-row__state" data-state={row.status}>
      <div className="tr-row__bar">
        <ProgressBar block thin {...(p.fraction !== null && { value: Math.round(p.fraction * 100) })} label={`${row.title}: ${p.label}`} />
        <span className="tr-row__label">{p.label}</span>
      </div>
      <Button size="sm" onClick={onCancel} aria-label={at("trs.cancelName", { title: row.title })}>
        {at("vp.cancel")}
      </Button>
    </div>
  );
}

const stoppedText = (r: Row): string => {
  if (r.status === "failed") return r.failure?.message ?? at("trs.failed");
  return at(r.status === "cancelled" ? "trs.cancelled" : "trs.interrupted");
};

function Stopped({ row, onResume, onDelete }: { row: Row; onResume(): void; onDelete(): void }) {
  const failed = row.status === "failed";
  return (
    <div className="tr-row__state" data-state={row.status}>
      <span className={failed ? "tr-row__error" : "tr-row__label"} role={failed ? "alert" : undefined}>
        {stoppedText(row)}
      </span>
      <span className="tr-row__btns">
        {row.audioBytes > 0 || row.chunksDone > 0 ? (
          <Button size="sm" onClick={onResume} aria-label={at("trs.named", { action: at(failed ? "dp.tryAgain" : "trs.resume"), title: row.title })}>
            {at(failed ? "dp.tryAgain" : "trs.resume")}
          </Button>
        ) : null}
        <Button size="sm" variant="danger" onClick={onDelete} aria-label={at("trs.named", { action: at("hp.delete"), title: row.title })}>
          {at("hp.delete")}
        </Button>
      </span>
    </div>
  );
}

function Details({ row, now }: { row: Row; now: number }) {
  return (
    <>
      {row.status === "done" ? <span className="tr-row__len">{lengthText(row.durationSec)}</span> : null}
      <span className="tr-row__when">
        <span>{dateText(row.createdAt, now)}</span>
        {row.status === "done" ? <span className="tr-row__removed">{removedText(row.daysLeft)}</span> : null}
      </span>
    </>
  );
}

function Actions({ row, onOpen, onDelete }: Pick<RowProps, "row" | "onOpen" | "onDelete">) {
  return (
    <span className="tr-row__acts">
      <Button size="sm" onClick={onOpen} aria-label={at("trs.openName", { title: row.title })}>
        {at("trs.open")}
      </Button>
      <IconButton name="trash" label={at("trs.named", { action: at("hp.delete"), title: row.title })} size={28} onClick={onDelete} />
    </span>
  );
}

/** One transcript in the list: title, kind, length, date and how long it stays; Open and Delete appear on hover or focus. A job that is not finished shows its progress, or why it stopped. */
export function TranscriptRow({ row, now, query = "", onOpen, onDelete, onCancel, onResume }: RowProps) {
  const kind = kindOf(row);
  const menu = useRowMenu();
  return (
    <div {...menu.rowProps} className="tr-row" data-testid="transcript-row" data-row={row.id} data-status={row.status}>
      <button type="button" className="tr-row__main" onClick={onOpen} disabled={kind === "live"} aria-label={at("trs.named", { action: at("trs.open"), title: row.title })}>
        <span className="tr-row__icon">
          <Icon name="file-text" size={16} />
        </span>
        <span className="tr-row__text">
          <span className="tr-row__title">{row.title}</span>
          <Meta row={row} />
          {row.snippet ? (
            <span className="tr-row__snippet">
              <Marked text={row.snippet} query={query} />
            </span>
          ) : null}
        </span>
        <Details row={row} now={now} />
      </button>
      {kind === "done" ? <Actions row={row} onOpen={onOpen} onDelete={onDelete} /> : null}
      {kind === "live" ? <Running row={row} onCancel={onCancel} /> : null}
      {kind === "stopped" ? <Stopped row={row} onResume={onResume} onDelete={onDelete} /> : null}
      <ContextMenuOnly menu={menu} label={row.title}>
        {kind === "done" ? (
          <DropdownMenuItem icon="file-text" onSelect={onOpen}>
            {at("trs.open")}
          </DropdownMenuItem>
        ) : null}
        {kind === "live" ? (
          <DropdownMenuItem icon="x" onSelect={onCancel}>
            {at("vp.cancel")}
          </DropdownMenuItem>
        ) : null}
        {kind === "stopped" && (row.audioBytes > 0 || row.chunksDone > 0) ? (
          <DropdownMenuItem icon="refresh" onSelect={onResume}>
            {at(row.status === "failed" ? "dp.tryAgain" : "trs.resume")}
          </DropdownMenuItem>
        ) : null}
        {kind !== "live" ? (
          <DropdownMenuItem icon="trash" destructive onSelect={onDelete}>
            {at("hp.delete")}
          </DropdownMenuItem>
        ) : null}
      </ContextMenuOnly>
    </div>
  );
}
