import type { Dispatch } from "react";
import { Button, EmptyState, Icon } from "@speakkit/ui";
import { useT } from "../../i18n";
import { LibraryList, type ListProps } from "./LibraryList";
import type { LibraryAction, LibraryUi, bodyKind } from "./page-model";

function Empty({ kind, ui, dispatch, pickFiles }: { kind: "library-empty" | "no-match" | "filter-empty"; ui: LibraryUi; dispatch: Dispatch<LibraryAction>; pickFiles(): void }) {
  const { t } = useT();
  const dialog = (k: "paste" | "url") => dispatch({ type: "dialog", dialog: { kind: k } });
  if (kind === "library-empty") {
    const ways = [
      { icon: "upload", title: t("lib.chooseFile"), sub: t("lib.emptyFileSub"), run: pickFiles },
      { icon: "file-text", title: t("lib.pasteText"), sub: t("lib.emptyPasteSub"), run: () => dialog("paste") },
      { icon: "world", title: t("lib.emptyUrl"), sub: t("lib.emptyUrlSub"), run: () => dialog("url") },
    ] as const;
    return (
      <div className="lib-ways">
        <h2>{t("lib.emptyTitle")}</h2>
        <p>{t("lib.emptyPick")}</p>
        <div>
          {ways.map((w) => (
            <button key={w.icon} type="button" className="lm-card lib-way" aria-label={w.title} title={w.sub} onClick={w.run}>
              <span className="lib-row__tile" aria-hidden="true">
                <Icon name={w.icon} size={16} />
              </span>
              <b>{w.title}</b>
              <span>{w.sub}</span>
            </button>
          ))}
        </div>
        <p className="lib-ways__drop">{t("lib.dropFooter")}</p>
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
  kind: ReturnType<typeof bodyKind>;
  ui: LibraryUi;
  list: ListProps;
  dispatch: Dispatch<LibraryAction>;
  pickFiles(): void;
}

/** Under the header and filters: the empty state that fits, or the result count and the list. */
export function LibraryBody({ kind, ui, list, dispatch, pickFiles }: BodyProps) {
  const { t } = useT();
  if (kind !== "list") return <Empty kind={kind} ui={ui} dispatch={dispatch} pickFiles={pickFiles} />;
  return (
    <>
      {list.hits && (
        <div className="lib-count" role="status">
          {t("lib.results", { n: list.docs.length + list.meetings.length })}{" "}
          <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "query", query: "" })}>
            {t("lib.clear")}
          </Button>
        </div>
      )}
      <LibraryList {...list} />
    </>
  );
}
