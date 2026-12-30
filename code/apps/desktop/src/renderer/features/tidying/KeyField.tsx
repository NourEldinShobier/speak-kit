import { useId } from "react";
import { Button, Icon, Spinner } from "@speakkit/ui";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { SERVICE_NAMES, type Check } from "./model";

const PROBLEMS = {
  refused: "tidy.refused",
  unreachable: "tidy.unreachable",
  "no-model": "tidy.noModel",
  "save-failed": "tidy.saveFailed",
  "encryption-unavailable": "tidy.cannot",
  failed: "tidy.failed",
} as const;

interface Props {
  id: RewriteProviderId;
  /** False while a saved key stands in the field. */
  entry: boolean;
  value: string;
  check: Check;
  onChange(value: string): void;
  onRecheck(): void;
}

/** The spinner or the tick at the end of the key field. */
function CheckState({ check }: { check: Check }) {
  const { t } = useT();
  return (
    <span className="tdy-field__state" role="status">
      {check === "checking" && (
        <>
          <Spinner size={15} />
          {t("tidy.checking")}
        </>
      )}
      {check === "works" && (
        <span className="tdy-ok">
          <Icon name="circle-check" size={15} />
          {t("tidy.works")}
        </span>
      )}
    </span>
  );
}

export function KeyField({ id, entry, value, check, onChange, onRecheck }: Props) {
  const { t } = useT();
  const field = useId();
  const service = SERVICE_NAMES[id];
  const problem = check === "idle" || check === "checking" || check === "works" ? undefined : PROBLEMS[check];
  return (
    <div className="tdy-key">
      <div className="tdy-key__head">
        <label htmlFor={field}>{t(entry ? "tidy.paste" : "tidy.yourKey")}</label>
        {entry && (
          <button type="button" className="tdy-link" onClick={() => void api.openExternal(`${id}-key`)}>
            {t("tidy.getKey")}
            <Icon name="external-link" size={16} />
          </button>
        )}
      </div>
      <div className={`tdy-field${problem === "tidy.refused" ? " tdy-field--bad" : ""}${entry ? "" : " tdy-field--saved"}`}>
        {entry ? (
          <input
            id={field}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            placeholder={t("tidy.placeholder", { service })}
            aria-invalid={problem === "tidy.refused"}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <input id={field} readOnly value={t("tidy.saved")} />
        )}
        <CheckState check={check} />
      </div>
      {entry && <p className="tdy-quiet">{t("tidy.what", { service })}</p>}
      {problem && (
        <p className="tdy-error" role="alert">
          <Icon name={check === "unreachable" ? "wifi-off" : "alert-circle"} size={14} />
          {t(problem, { service })}
        </p>
      )}
      {(check === "unreachable" || check === "failed") && (
        <Button className="tdy-again" iconLeft="refresh" onClick={onRecheck}>
          {t("tidy.checkAgain")}
        </Button>
      )}
    </div>
  );
}
