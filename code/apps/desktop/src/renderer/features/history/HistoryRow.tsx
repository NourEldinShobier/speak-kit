import { Checkbox, Icon, IconButton } from "@speakkit/ui";
import type { HistoryItem } from "../../../shared/dictation/contract";
import "../../../shared/i18n/packs/dictpages";
import { useT } from "../../i18n";
import { clockText, entryLabel, rowApp, timeText } from "../dictation";

const tile = (item: HistoryItem) => (item.kind === "restored" ? "alert-circle" : item.outcome === "copied" ? "copy" : "keyboard");

/** One entry: icon tile, the text, "10:42 · Slack", and Copy / Paste again / Fix. Names carry the entry's words. */
export function HistoryRow({
  item,
  copied,
  onCopy,
  onFix,
  onDelete,
  onPaste,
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
  /** Only the newest entry can be pasted again. */
  onPaste?: (() => void) | undefined;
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
        <Icon name={tile(item)} size={16} />
      </span>
      <div className="hist-row__body">
        <p className="hist-row__text" dir="auto">
          {item.text}
        </p>
        <p className="hist-row__meta">
          <span>
            {timeText(item.at)} · {rowApp(item) || "Speak Kit"}
          </span>
          {recovered ? (
            <span className="hist-row__badge" title={t("hp.recoveredHint")}>
              {t("hp.recovered")}
            </span>
          ) : null}
          {item.recording && onToggle ? (
            <button type="button" className="dict-hist__rec" aria-expanded={open} aria-label={`${t("hp.play")}: ${label}`} onClick={onToggle}>
              <Icon name="player-play" size={10} /> {clockText(item.durationMs)}
            </button>
          ) : null}
        </p>
      </div>
      <div className="hist-row__acts" data-copied={copied || undefined}>
        {onRetry && (
          <button type="button" className="hist-act" onClick={onRetry}>
            {t("hp.retry")}
          </button>
        )}
        <button type="button" className="hist-act" data-hist-copy aria-label={`${t("hp.copy")}: ${label}`} onClick={onCopy}>
          {copied ? t("hp.copied") : t("hp.copy")}
        </button>
        {onPaste && (
          <button type="button" className="hist-act" aria-label={`${t("hp.pasteAgain")}: ${label}`} onClick={onPaste}>
            {t("hp.pasteAgain")}
          </button>
        )}
        <button type="button" className="hist-act hist-act--fix" aria-label={`${t("hp.fix")}: ${label}`} onClick={onFix}>
          {t("hp.fix")}
        </button>
        <IconButton name="trash" label={`${t("hp.delete")}: ${label}`} size={24} onClick={onDelete} />
        <span className="dict-hist__sr" role="status">
          {copied ? t("hp.copied") : ""}
        </span>
      </div>
    </div>
  );
}
