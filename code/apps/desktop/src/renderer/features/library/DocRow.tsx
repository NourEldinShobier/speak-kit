import { DropdownMenuItem, DropdownMenuSeparator, Icon, ProgressBar } from "@speakkit/ui";
import type { DocMeta, SearchHit } from "../../../shared/library/contract";
import "../../../shared/i18n/packs/home";
import { useT } from "../../i18n";
import { RowMenu, useRowMenu } from "../row-menu";
import { listSep } from "../../../shared/i18n";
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

export interface RowActions {
  onOpen(): void;
  onPlay(): void;
  onCopy(): void;
  onRename(): void;
  onSaveAudio(): void;
  onExportText(): void;
  onFinished(): void;
  onReveal(): void;
  onDelete(): void;
}

/** The middle column: how far the reading is, finished, or a scan that still needs reading. */
function RowStatus({ status, scanned }: { status: ReturnType<typeof rowStatus>; scanned: boolean }) {
  const { t } = useT();
  let content = null;
  if (scanned) {
    content = (
      <>
        <Icon name="scan" size={16} /> {t("lib.scanned")}
      </>
    );
  } else if (status.kind === "progress") {
    content = (
      <>
        <ProgressBar value={status.percent} thin label={t("lib.readPct", { percent: status.percent })} />
        <span>{status.percent}%</span>
      </>
    );
  } else if (status.kind === "finished") {
    content = (
      <>
        <Icon name="check" size={12} /> {status.label}
      </>
    );
  }
  return <span className="lib-row__status">{content}</span>;
}

function RowMenuItems({ doc, actions }: { doc: DocMeta; actions: RowActions }) {
  const { t } = useT();
  return (
    <>
      <DropdownMenuItem icon="external-link" onSelect={actions.onOpen}>
        {t("lib.openItem")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="player-play" onSelect={actions.onPlay}>
        {t("lib.play")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="copy" onSelect={actions.onCopy}>
        {t("lib.copyText")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="pencil" onSelect={actions.onRename}>
        {t("lib.rename")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="download" onSelect={actions.onSaveAudio}>
        {t("lib.saveAudio")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="file-text" onSelect={actions.onExportText}>
        {t("lib.exportText")}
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
  const menu = useRowMenu();
  const status = rowStatus(doc, speed, t);
  const halfHeard = status.kind === "progress" && status.percent > 0;
  const line = doc.source === "url" ? t("lib.webPage", { origin: subtitle(doc, t) }) : subtitle(doc, t);
  // A pasted text or file that would only repeat its title says what it is instead.
  const sub = (doc.source === "paste" || doc.source === "file") && line.trim() === doc.title.trim() ? t(doc.source === "file" ? "home.kind.file" : "home.kind.paste") : line;
  // Any text shows at least 0:01.
  const length = doc.wordCount > 0 ? Math.max(1000, estimateMs(doc.wordCount, speed)) : 0;
  return (
    <li className="lib-row" data-testid="doc-row" {...menu.rowProps}>
      <button type="button" className="lib-row__main" onClick={actions.onOpen} aria-label={t("lib.open", { title: doc.title })}>
        <span className={`lib-row__tile${halfHeard ? " lib-row__tile--half" : ""}`}>
          <Icon name={rowIcon(doc).icon} size={18} />
        </span>
        <span className="lib-row__text">
          <span className="lib-row__title" dir="auto">
            <Marked text={doc.title} query={query} />
          </span>
          <span className="lib-row__sub">
            <Marked text={hit?.snippet || sub} query={query} />
            <span className="lib-row__subday">
              {listSep(lang.locale)}
              {dayLabel(doc.openedAt ?? doc.addedAt, now, lang)}
            </span>
          </span>
        </span>
        <RowStatus status={status} scanned={!!doc.needsOcr} />
        <span className="lib-row__len">{doc.needsOcr ? "" : clock(length)}</span>
        <span className="lib-row__day">{dayLabel(doc.openedAt ?? doc.addedAt, now, lang)}</span>
      </button>
      <RowMenu menu={menu} label={t("lib.more", { title: doc.title })}>
        <RowMenuItems doc={doc} actions={actions} />
      </RowMenu>
    </li>
  );
}
