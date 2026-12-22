import { Badge, DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, Icon, IconButton, ProgressBar } from "@speakkit/ui";
import type { DocMeta, SearchHit } from "../../../shared/library/contract";
import { useT } from "../../i18n";
import { clock, dayLabel, estimateMs, highlightParts, rowIcon, rowStatus, subtitle } from "./model";

function Marked({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map(([t, hit], i) =>
        hit ? (
          <mark key={i} className="lib-mark">
            {t}
          </mark>
        ) : (
          t
        ),
      )}
    </>
  );
}

interface RowActions {
  onOpen(): void;
  onPlay(): void;
  onRename(): void;
  onFinished(): void;
  onReveal(): void;
  onDelete(): void;
}

/** The middle column: how much is left, finished, or a scan that still needs reading. A new reading says so beside its title. */
function RowStatus({ status, scanned }: { status: ReturnType<typeof rowStatus>; scanned: boolean }) {
  const { t } = useT();
  let content = null;
  if (scanned) {
    content = (
      <Badge className="lib-badge lib-badge--scan">
        <Icon name="scan" size={16} /> {t("lib.scanned")}
      </Badge>
    );
  } else if (status.kind === "progress") {
    content = (
      <>
        <span>{status.label}</span>
        <ProgressBar value={status.percent} thin label={t("lib.readPct", { percent: status.percent })} />
      </>
    );
  } else if (status.kind === "finished") {
    content = (
      <Badge className="lib-badge lib-badge--ok">
        <Icon name="check" size={12} /> {status.label}
      </Badge>
    );
  }
  return <span className="lib-row__status">{content}</span>;
}

function RowMenuItems({ doc, actions }: { doc: DocMeta; actions: RowActions }) {
  const { t } = useT();
  return (
    <>
      <DropdownMenuItem icon="player-play" onSelect={actions.onPlay}>
        {t("lib.play")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="pencil" onSelect={actions.onRename}>
        {t("lib.rename")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="circle-check" onSelect={actions.onFinished}>
        {doc.finished ? t("lib.markUnfinished") : t("lib.markFinished")}
      </DropdownMenuItem>
      {doc.path ? (
        <DropdownMenuItem icon="folder" onSelect={actions.onReveal}>
          {t("lib.showFolder")}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuItem icon="trash" destructive onSelect={actions.onDelete}>
        {t("lib.delete")}
      </DropdownMenuItem>
    </>
  );
}

export function DocRow({ doc, speed, now, query, hit, actions }: { doc: DocMeta; speed: number; now: number; query: string; hit?: SearchHit | undefined; actions: RowActions }) {
  const lang = useT();
  const { t } = lang;
  const status = rowStatus(doc, speed, t);
  const tile = rowIcon(doc);
  return (
    <li className="lib-row" data-testid="doc-row">
      <button type="button" className="lib-row__main" onClick={actions.onOpen} aria-label={t("lib.open", { title: doc.title })}>
        <span className={`lib-row__tile lib-row__tile--${tile.tone}`}>
          <Icon name={tile.icon} size={18} />
        </span>
        <span className="lib-row__text">
          <span className="lib-row__head">
            <span className="lib-row__title" dir="auto">
              <Marked text={doc.title} query={query} />
            </span>
            {status.kind === "new" && !doc.needsOcr && <Badge className="lib-badge lib-badge--new">{status.label}</Badge>}
          </span>
          <span className="lib-row__sub">{hit?.snippet ? <Marked text={hit.snippet} query={query} /> : <Marked text={subtitle(doc, t)} query={query} />}</span>
        </span>
        <RowStatus status={status} scanned={!!doc.needsOcr} />
        <span className="lib-row__len">{doc.needsOcr ? "" : clock(estimateMs(doc.wordCount, speed))}</span>
        <span className="lib-row__day">{dayLabel(doc.openedAt ?? doc.addedAt, now, lang)}</span>
      </button>
      <DropdownMenu trigger={<IconButton name="dots" variant="ghost" label={t("lib.more", { title: doc.title })} size={28} />}>
        <RowMenuItems doc={doc} actions={actions} />
      </DropdownMenu>
    </li>
  );
}
