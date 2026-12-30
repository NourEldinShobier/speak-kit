import { useEffect, useRef, type Dispatch } from "react";
import { DropdownMenu, DropdownMenuItem, IconButton, TextInput } from "@speakkit/ui";
import { useT } from "../../i18n";
import { FILTERS, SORTS } from "./model";
import type { LibraryAction, LibraryUi } from "./page-model";

/** Filters, "Find in Library" and the order; shown from 8 items on. */
export function LibraryFilters({ ui, dispatch }: { ui: LibraryUi; dispatch: Dispatch<LibraryAction> }) {
  const { t } = useT();
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onPress = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyF") return;
      e.preventDefault();
      wrap.current?.querySelector("input")?.focus();
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, []);
  return (
    <div className="lib-bar">
      <div className="lib-chips" role="group" aria-label={t("lib.filter")}>
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="lib-chip" aria-pressed={ui.filter === f.id} onClick={() => dispatch({ type: "filter", filter: f.id })}>
            {t(`lib.filter.${f.id}`)}
          </button>
        ))}
      </div>
      <div className="lib-bar__end">
        <div ref={wrap} className="lib-find">
          <TextInput
            icon="search"
            size="md"
            aria-label={t("lib.find")}
            placeholder={t("lib.find")}
            value={ui.query}
            onChange={(e) => dispatch({ type: "query", query: e.target.value })}
            className="lib-search"
          />
        </div>
        <DropdownMenu trigger={<IconButton name="adjustments-horizontal" variant="ghost" label={t("lib.sortBy", { label: t(`lib.sort.${ui.sort}`) })} size={28} />}>
          {SORTS.map((o) => (
            <DropdownMenuItem key={o.id} selected={ui.sort === o.id} onSelect={() => dispatch({ type: "sort", sort: o.id })}>
              {t(`lib.sort.${o.id}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenu>
      </div>
    </div>
  );
}
