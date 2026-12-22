import { Button, Checkbox, DropdownMenu, DropdownMenuItem, Icon, IconButton } from "@speakkit/ui";
import type { HistoryItem } from "../../../shared/dictation/contract";
import "../../../shared/i18n/packs/dictpages";
import { useT } from "../../i18n";
import { clockText, entryLabel, rowApp, timeText } from "../dictation";

/** One entry: icon tile, the text, "Slack, 10:42", Copy and a menu with Fix a word and Delete. Names carry the entry's words. */
export function HistoryRow({
  item,
  copied,
  onCopy,
  onFix,
  onDelete,
  onRetry,
  open,
  onToggle,
  selection,
}: {
  item: HistoryItem;
  copied: boolean;
  onCopy: () => void;
  /** Opens the editor that turns the person's fixes into words. */
  onFix: () => void;
  onDelete: () => void;
  /** Only an entry whose text never went in can be tried again. */
  onRetry?: (() => void) | undefined;
  open?: boolean;
  onToggle?: () => void;
  /** Selection mode: whether the entry is ticked and how to tick it. */
  selection?: { checked: boolean; toggle: () => void };
}) {
  const { t } = useT();
  const label = entryLabel(item.text);
  const recovered = item.kind === "restored";
  return (
    <div className="lm-row hist-row" data-testid="history-row" data-row={item.id} data-recovered={recovered || undefined}>
      {selection && <Checkbox aria-label={`${t("hp.select")}: ${label}`} checked={selection.checked} onChange={selection.toggle} />}
      <span className="hist-row__tile" aria-hidden>
        <Icon name={recovered ? "alert-circle" : "microphone"} size={16} />
      </span>
      <div className="hist-row__body">
        <p className="hist-row__text" dir="auto">
          {item.text}
        </p>
        <p className="hist-row__meta">
          <span>
            {rowApp(item) || "Speak Kit"}, {timeText(item.at)}
          </span>
          {recovered ? (
            <span className="hist-row__badge" title={t("hp.recoveredHint")}>
              {t("hp.recovered")}
            </span>
          ) : null}
          {item.recording && onToggle ? (
            <button type="button" className="dict-hist__rec" aria-expanded={open} aria-label={`${t("hp.play")}: ${label}`} onClick={onToggle}>
              <Icon name="player-play" size={16} /> {clockText(item.durationMs)}
            </button>
          ) : null}
        </p>
      </div>
      <div className="hist-row__acts">
        {onRetry && (
          <Button size="sm" onClick={onRetry}>
            {t("hp.retry")}
          </Button>
        )}
        <Button size="sm" iconLeft="copy" data-hist-copy aria-label={`${t("hp.copy")}: ${label}`} onClick={onCopy}>
          {copied ? t("hp.copied") : t("hp.copy")}
        </Button>
        <DropdownMenu trigger={<IconButton name="dots" size={28} label={`${t("hp.moreActions")}: ${label}`} />}>
          <DropdownMenuItem icon="pencil" onSelect={onFix}>
            {t("hp.fixWord")}
          </DropdownMenuItem>
          <DropdownMenuItem icon="trash" destructive onSelect={onDelete}>
            {t("hp.delete")}
          </DropdownMenuItem>
        </DropdownMenu>
        <span className="dict-hist__sr" role="status">
          {copied ? t("hp.copied") : ""}
        </span>
      </div>
    </div>
  );
}
