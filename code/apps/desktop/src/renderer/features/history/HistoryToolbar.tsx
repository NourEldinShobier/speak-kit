import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, IconButton, TextInput } from "@speakkit/ui";
import "../../../shared/i18n/packs/dictpages";
import { useT } from "../../i18n";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { RETENTION_OPTIONS, dictation, patchDictation } from "../dictation";

interface ToolbarProps {
  search: string;
  setSearch: (s: string) => void;
  empty: boolean;
  /** Nothing was dictated yet: only the menu stays. */
  none: boolean;
  /** The entries are not here yet: the whole toolbar waits. */
  loading: boolean;
  retention: DictationStatus["settings"]["retention"];
  keepRecordings: boolean;
  onClear: () => void;
  onRecordings: () => void;
  /** Selection mode: null when off. */
  picked: ReadonlySet<string> | null;
  shown: number;
  setSelecting: (on: boolean) => void;
  selectAll: () => void;
  onDeleteSelected: () => void;
}

function Tools(p: ToolbarProps) {
  const { t } = useT();
  const { picked } = p;
  if (picked)
    return (
      <>
        <Button disabled={p.shown === 0} onClick={p.selectAll}>
          {t("hp.selectAll")}
        </Button>
        <Button className="dict-clear" disabled={picked.size === 0} onClick={p.onDeleteSelected}>
          {t("hp.deleteSelected", { n: picked.size })}
        </Button>
        <Button onClick={() => p.setSelecting(false)}>{t("vp.done")}</Button>
      </>
    );
  return (
    <>
      {p.none ? null : (
        <>
          <Button disabled={p.empty} onClick={() => p.setSelecting(true)}>
            {t("hp.select")}
          </Button>
          <Button iconLeft="download" disabled={p.empty} onClick={() => void dictation.historyExport()}>
            {t("hp.export")}
          </Button>
        </>
      )}
      <DropdownMenu trigger={<IconButton name="dots" size={32} variant="secondary" label={t("hp.moreActions")} disabled={p.loading} />}>
        <DropdownMenuItem icon="microphone" onSelect={p.onRecordings}>
          {t("hp.keepRec", { state: p.keepRecordings ? t("hp.stateOn") : t("hp.stateOff") })}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t("hp.keepFor")}</DropdownMenuLabel>
        {RETENTION_OPTIONS.map((o) => (
          <DropdownMenuItem key={o.value} selected={o.value === p.retention} onSelect={() => void patchDictation({ retention: o.value })}>
            {o.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem icon="trash" disabled={p.empty} onSelect={p.onClear}>
          {t("hp.clearAll")}
        </DropdownMenuItem>
      </DropdownMenu>
    </>
  );
}

/** Search, Select, Export; Clear all and Keep recordings sit in the menu. */
export function Toolbar(p: ToolbarProps) {
  const { t } = useT();
  // Nothing was dictated yet: no toolbar over the empty card.
  if (p.none) return null;
  return (
    <div className="dict-hist__bar" data-selecting={p.picked ? "" : undefined}>
      {p.none ? null : (
        <TextInput
          icon="search"
          aria-label={t("hp.search")}
          placeholder={t("hp.search")}
          value={p.search}
          disabled={p.empty}
          onChange={(e) => p.setSearch(e.target.value)}
          frameClassName="dict-hist__search"
        />
      )}
      <div className="dict-hist__tools">
        <Tools {...p} />
      </div>
    </div>
  );
}
