import type { Dispatch } from "react";
import { Button, EmptyState, Icon, ProgressBar, Select, onArrowKeys } from "@speakkit/ui";
import type { DocMeta, SearchHit } from "../../../shared/library/contract";
import { useT } from "../../i18n";
import { DocRow } from "./DocRow";
import { library } from "./api";
import { clock, estimateMs, FILTERS, leftMs, SORTS, type SortId } from "./model";
import { bodyKind, type LibraryAction, type LibraryUi, type LibraryView } from "./page-model";

/** "Continue listening": the reading last left part way, with what is left of it. */
function ContinueCard({ doc, speed, open }: { doc: DocMeta; speed: number; open(doc: DocMeta): void }) {
  const { t } = useT();
  const percent = Math.round(doc.progress.fraction * 100);
  return (
    <section className="lib-continue" data-testid="continue-card">
      <span className="lib-continue__icon">
        <Icon name="headphones" size={20} />
      </span>
      <div className="lib-continue__text">
        <span className="lib-continue__caps">{t("lib.continueTitle")}</span>
        <h2 dir="auto">{doc.title}</h2>
        <p>
          <span>{t("lib.leftOf", { left: clock(leftMs(doc, speed)), total: clock(estimateMs(doc.wordCount, speed)) })}</span>
          <span>{percent}%</span>
        </p>
        <ProgressBar value={percent} thin label={t("lib.readPct", { percent })} />
      </div>
      <Button variant="primary" iconLeft="player-play" onClick={() => open(doc)}>
        {t("lib.continue")}
      </Button>
    </section>
  );
}

function FilterBar({ ui, dispatch }: { ui: LibraryUi; dispatch: Dispatch<LibraryAction> }) {
  const { t } = useT();
  return (
    <div className="lib-bar">
      <div className="lib-chips" role="group" aria-label={t("lib.filter")}>
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="lib-chip" aria-pressed={ui.filter === f.id} onClick={() => dispatch({ type: "filter", filter: f.id })}>
            {t(`lib.filter.${f.id}`)}
          </button>
        ))}
      </div>
      <Select
        label={t("lib.sort")}
        options={SORTS.map((o) => ({ value: o.id, label: t(`lib.sort.${o.id}`) }))}
        renderValue={(o) => t("lib.sortBy", { label: String(o?.label ?? "") })}
        value={ui.sort}
        onChange={(v) => dispatch({ type: "sort", sort: v as SortId })}
      />
    </div>
  );
}

function Empty({ kind, ui, dispatch, pickFiles }: { kind: "library-empty" | "no-match" | "filter-empty"; ui: LibraryUi; dispatch: Dispatch<LibraryAction>; pickFiles(): void }) {
  const { t } = useT();
  const dialog = (k: "paste" | "url") => dispatch({ type: "dialog", dialog: { kind: k } });
  if (kind === "library-empty") {
    const ways = [
      { icon: "upload", tint: "blue", title: t("lib.chooseFile"), sub: t("lib.emptyFileSub"), run: pickFiles },
      { icon: "file-text", tint: "purple", title: t("lib.pasteText"), sub: t("lib.emptyPasteSub"), run: () => dialog("paste") },
      { icon: "world", tint: "info", title: t("lib.emptyUrl"), sub: t("lib.emptyUrlSub"), run: () => dialog("url") },
    ] as const;
    return (
      <div className="lib-ways">
        <span className="lib-ways__icon" aria-hidden="true">
          <span>
            <Icon name="book" size={22} />
          </span>
        </span>
        <h2>{t("lib.emptyTitle")}</h2>
        <p>{t("lib.emptyPick")}</p>
        <div>
          {ways.map((w) => (
            <button key={w.icon} type="button" className="lm-card lib-way" aria-label={w.title} title={w.sub} onClick={w.run}>
              <span className={`sk-tile lib-way__tile lib-way__tile--${w.tint}`} aria-hidden="true">
                <Icon name={w.icon} size={16} />
              </span>
              <b>{w.title}</b>
              <span>{w.sub}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (kind === "no-match") {
    return (
      <EmptyState
        icon="search"
        title={t("lib.noMatchTitle", { query: ui.query })}
        primary={{ label: t("lib.clearSearch"), onClick: () => dispatch({ type: "query", query: "" }) }}
        secondary={{ label: t("lib.addText"), onClick: () => dialog("paste") }}
      >
        {t("lib.noMatchBody")}
      </EmptyState>
    );
  }
  return (
    <EmptyState icon="book" title={t("lib.hereTitle")} primary={{ label: t("lib.showAll"), onClick: () => dispatch({ type: "filter", filter: "all" }) }}>
      {t("lib.filterEmpty")}
    </EmptyState>
  );
}

interface BodyProps {
  loaded: boolean;
  ui: LibraryUi;
  view: LibraryView;
  hits: ReadonlyMap<string, SearchHit> | null;
  speed: number;
  now: number;
  dispatch: Dispatch<LibraryAction>;
  pickFiles(): void;
  open(doc: DocMeta, play?: boolean): void;
  refresh(): Promise<void>;
}

function List({ view, ui, hits, speed, now, dispatch, open, refresh }: Omit<BodyProps, "loaded" | "pickFiles">) {
  const dialog = (kind: "rename" | "delete", doc: DocMeta) => dispatch({ type: "dialog", dialog: { kind, doc } });
  return (
    <ul className="lib-list" onKeyDown={onArrowKeys(".lib-row__main")}>
      {view.visible.map((d) => (
        <DocRow
          key={d.id}
          doc={d}
          speed={speed}
          now={now}
          query={ui.query}
          hit={hits?.get(d.id)}
          actions={{
            onOpen: () => open(d, false),
            onPlay: () => open(d),
            onRename: () => dialog("rename", d),
            onFinished: () => void library.setFinished(d.id, !d.finished).then(refresh),
            onReveal: () => void library.showInFolder(d.id),
            onDelete: () => dialog("delete", d),
          }}
        />
      ))}
    </ul>
  );
}

/** Under the header: the empty state that fits, or the resume card, filters, result count and the list. */
export function LibraryBody(p: BodyProps) {
  const { t } = useT();
  const kind = bodyKind(p.loaded, p.view, !!p.hits);
  if (kind === "library-empty") return <Empty kind={kind} ui={p.ui} dispatch={p.dispatch} pickFiles={p.pickFiles} />;
  return (
    <>
      {p.view.resume && <ContinueCard doc={p.view.resume} speed={p.speed} open={p.open} />}
      <FilterBar ui={p.ui} dispatch={p.dispatch} />
      {p.hits && (
        <div className="lib-count" role="status">
          {t("lib.results", { n: p.view.visible.length })}{" "}
          <Button size="sm" variant="ghost" onClick={() => p.dispatch({ type: "query", query: "" })}>
            {t("lib.clear")}
          </Button>
        </div>
      )}
      {kind === "list" ? <List {...p} /> : <Empty kind={kind} ui={p.ui} dispatch={p.dispatch} pickFiles={p.pickFiles} />}
    </>
  );
}
