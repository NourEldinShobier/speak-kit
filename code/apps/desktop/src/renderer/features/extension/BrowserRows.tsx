import { Button, Icon, StatusPill } from "@speakkit/ui";
import type { ExtensionInfo } from "../../../shared/ipc";
import { useT } from "../../i18n";
import "./install.css";

type Row = NonNullable<ExtensionInfo["statuses"]>[number];
const TONE = { "up-to-date": "green", updating: "blue", "needs-click": "orange", "not-installed": "neutral" } as const;
/** Id of the row for an extension whose browser cannot be named (see main/browser-status.ts). */
const OTHER = "other";

interface Props {
  info: ExtensionInfo;
  onOpen(id: string): void;
  /** Connected page: list every other browser under "Another browser", with "Set up" where the extension is missing. */
  onSetUp?: (id: string) => void;
  /** the browser the card above already names */
  skip?: string | undefined;
}

/** One row per detected browser with a plain state; "needs one click" names the step and offers its one button. Without `onSetUp`, nothing is shown until some browser has the extension. */
export function BrowserRows({ info, onOpen, onSetUp, skip }: Props) {
  const { t } = useT();
  const statuses = info.statuses ?? [];
  const rows: Row[] = onSetUp
    ? [...info.browsers.map((b) => statuses.find((r) => r.id === b.id) ?? { id: b.id, state: "not-installed" as const }), ...statuses.filter((r) => r.id === OTHER)].filter((r) => r.id !== skip)
    : statuses;
  if (!rows.length || (!onSetUp && !rows.some((r) => r.state !== "not-installed"))) return null;
  const opens = info.selected ?? info.browsers[0]?.id ?? null;
  const name = (r: Row) => (r.id === OTHER ? t("ext.row.other") : (info.browsers.find((b) => b.id === r.id)?.name ?? r.id));
  const list = (
    <div className="sk-browsers" data-testid="browser-rows" role="list" aria-label={t("ext.browsers")}>
      {rows.map((r) => (
        <div className="sk-browsers__row" role="listitem" key={r.id} data-state={r.state}>
          <span className="sk-conn__tile">
            <Icon name="world" size={18} />
          </span>
          <div className="sk-browsers__text">
            <strong>{name(r)}</strong>
            {r.state === "needs-click" && <span>{t(r.step === "load-folder" ? "ext.step.load-folder" : "ext.step.reload-extension")}</span>}
            {r.state === "updating" && <span>{t("ext.wait")}</span>}
            {onSetUp && r.state === "not-installed" && <span>{t("s.browser.notSetUp")}</span>}
          </div>
          {!(onSetUp && r.state === "not-installed") && <StatusPill tone={TONE[r.state]}>{t(`ext.state.${r.state}`)}</StatusPill>}
          {r.state === "needs-click" && (r.id !== OTHER || opens) && (
            // The generic row names no browser: its button opens the extensions page of the browser picked below.
            <Button size="sm" variant="primary" onClick={() => onOpen(r.id === OTHER ? opens! : r.id)}>
              {t("ext.open")}
            </Button>
          )}
          {onSetUp && r.state === "not-installed" && (
            <Button size="sm" aria-label={`${t("s.browser.setUp")}: ${name(r)}`} onClick={() => onSetUp(r.id)}>
              {t("s.browser.setUp")}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
  return onSetUp ? (
    <section>
      <h2 className="sk-conn__head">{t("s.browser.another")}</h2>
      {list}
    </section>
  ) : (
    list
  );
}
