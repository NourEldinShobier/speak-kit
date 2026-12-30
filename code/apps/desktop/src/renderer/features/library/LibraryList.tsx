import { onArrowKeys } from "@speakkit/ui";
import type { DocMeta, SearchHit } from "../../../shared/library/contract";
import { useT } from "../../i18n";
import { DocRow, type RowActions } from "./DocRow";

export interface ListProps {
  docs: DocMeta[];
  speed: number;
  now: number;
  query: string;
  hits: ReadonlyMap<string, SearchHit> | null;
  actionsFor(doc: DocMeta): RowActions;
}

/** One card with the readings, already filtered and in the chosen order. */
export function LibraryList(p: ListProps) {
  const { t } = useT();
  return (
    <div className="lib-card">
      <ul className="lib-list" onKeyDown={onArrowKeys(".lib-row__main")}>
        {p.docs.map((d) => (
          <DocRow key={d.id} doc={d} speed={p.speed} now={p.now} query={p.query} hit={p.hits?.get(d.id)} actions={p.actionsFor(d)} />
        ))}
      </ul>
      <p className="lib-card__foot">{t("lib.dropFooter")}</p>
    </div>
  );
}
