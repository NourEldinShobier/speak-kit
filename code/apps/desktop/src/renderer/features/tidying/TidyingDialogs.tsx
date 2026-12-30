import type { RewriteProviderList } from "../../../shared/dictation/contract";
import "../../../shared/i18n/packs/tidying";
import { ChooseDialog } from "./ChooseDialog";
import { ServiceDialog } from "./ServiceDialog";
import "./tidying.css";

export type Step = "choose" | "service";

export function TidyingDialogs({ list, reload, step, onStep }: { list: RewriteProviderList; reload(): Promise<void>; step: Step; onStep(step: Step | null): void }) {
  const close = () => onStep(null);
  return step === "choose" ? (
    <ChooseDialog list={list} reload={reload} onOnline={() => onStep("service")} onClose={close} />
  ) : (
    <ServiceDialog list={list} reload={reload} onBack={() => onStep("choose")} onClose={close} />
  );
}
