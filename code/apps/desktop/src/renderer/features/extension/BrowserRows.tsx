import { Button, StatusPill } from "@speakkit/ui";
import type { ExtensionInfo } from "../../../shared/ipc";
import { useT } from "../../i18n";

type Row = NonNullable<ExtensionInfo["statuses"]>[number];
const TONE = { "up-to-date": "green", updating: "blue", "needs-click": "orange", "not-installed": "neutral" } as const;
/** Id of the row for an extension whose browser cannot be named (see main/browser-status.ts). */
const OTHER = "other";

/** One row per detected browser with a plain state; "needs one click" names the step and offers its one button. Nothing is shown until some browser has the extension. */
export function BrowserRows({ info, onOpen }: { info: ExtensionInfo; onOpen(id: string): void }) {
  const { t } = useT();
  const rows = info.statuses;
  if (!rows?.some((r) => r.state !== "not-installed")) return null;
  const opens = info.selected ?? info.browsers[0]?.id ?? null;
  const name = (r: Row) => (r.id === OTHER ? t("ext.row.other") : (info.browsers.find((b) => b.id === r.id)?.name ?? r.id));
  return (
    <div className="sk-browsers" data-testid="browser-rows" role="list" aria-label={t("ext.browsers")}>
      {rows.map((r) => (
        <div className="sk-browsers__row" role="listitem" key={r.id} data-state={r.state}>
          <div className="sk-browsers__text">
            <strong>{name(r)}</strong>
            {r.state === "needs-click" && <span>{t(r.step === "load-folder" ? "ext.step.load-folder" : "ext.step.reload-extension")}</span>}
            {r.state === "updating" && <span>{t("ext.wait")}</span>}
          </div>
          <StatusPill tone={TONE[r.state]}>{t(`ext.state.${r.state}`)}</StatusPill>
          {r.state === "needs-click" && (r.id !== OTHER || opens) && (
            // The generic row names no browser: its button opens the extensions page of the browser picked below.
            <Button size="sm" variant="primary" onClick={() => onOpen(r.id === OTHER ? opens! : r.id)}>
              {t("ext.open")}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
