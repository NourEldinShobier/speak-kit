import { onArrowKeys } from "@speakkit/ui";
import type { Row } from "@speakkit/transcripts";
import type { DocMeta, SearchHit } from "../../../shared/library/contract";
import type { Meeting } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { MeetingRow, UnfinishedRow } from "../meetings";
import { DocRow, type RowActions } from "./DocRow";
import { byMeetingOrder, type SortId } from "./model";

export interface ListProps {
  docs: DocMeta[];
  meetings: Row[];
  unfinished: { list: Meeting[]; reload(): void };
  sort: SortId;
  speed: number;
  now: number;
  query: string;
  hits: ReadonlyMap<string, SearchHit> | null;
  actionsFor(doc: DocMeta): RowActions;
  openMeeting(id: string): void;
}

/** One card: recordings to recover first, then readings and meetings in the chosen order. */
export function LibraryList(p: ListProps) {
  const { t } = useT();
  const rows = byMeetingOrder(p.docs, p.meetings, p.sort, p.speed);
  return (
    <div className="lib-card">
      <ul className="lib-list" onKeyDown={onArrowKeys(".lib-row__main")}>
        {p.unfinished.list.map((m) => (
          <UnfinishedRow key={m.id} meeting={m} onChanged={p.unfinished.reload} />
        ))}
        {rows.map((r) =>
          "doc" in r ? (
            <DocRow key={r.doc.id} doc={r.doc} speed={p.speed} now={p.now} query={p.query} hit={p.hits?.get(r.doc.id)} actions={p.actionsFor(r.doc)} />
          ) : (
            <MeetingRow key={r.meeting.id} row={r.meeting} onOpen={p.openMeeting} />
          ),
        )}
      </ul>
      <p className="lib-card__foot">{t("lib.dropFooter")}</p>
    </div>
  );
}
