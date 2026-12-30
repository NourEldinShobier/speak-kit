import { useState } from "react";
import { Button, Chip, SettingRow } from "@speakkit/ui";
import "../../../shared/i18n/packs/tidying";
import { useT } from "../../i18n";
import { rowView } from "./model";
import { TidyingDialogs, type Step } from "./TidyingDialogs";
import { useOnline, useProviders } from "./useProviders";

/** "Tidy my text with": where dictated text is tidied, and the dialogs that change it. */
export function TidyingRow({ className }: { className?: string }) {
  const { t } = useT();
  const { list, reload } = useProviders();
  const online = useOnline();
  const [step, setStep] = useState<Step | null>(null);
  if (!list) return null;
  const view = rowView(list.writer, online);
  return (
    <>
      <SettingRow
        {...(className && { className })}
        label={t("tidy.row")}
        description={
          view.service
            ? t((list.speech ?? "local") === "local" ? "tidy.textGoes" : "tidy.textSent", { service: view.service })
            : t((list.speech ?? "local") === "local" ? "tidy.nothingLeaves" : "tidy.textLocal")
        }
        control={
          <div className="tdy-control">
            {view.offline && <Chip icon="wifi-off">{t("tidy.offline")}</Chip>}
            <Button aria-haspopup="dialog" aria-label={`${t("tidy.row")}: ${view.service ?? t("tidy.thisComputer")}`} onClick={() => setStep("choose")}>
              {view.service ?? t("tidy.thisComputer")}
            </Button>
          </div>
        }
      />
      {step && <TidyingDialogs list={list} reload={reload} step={step} onStep={setStep} />}
    </>
  );
}
