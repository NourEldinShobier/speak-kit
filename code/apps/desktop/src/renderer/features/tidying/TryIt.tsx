import { useCallback, useEffect, useState } from "react";
import { Button } from "@speakkit/ui";
import { TRY_SAMPLE, type RewriteTryResult } from "../../../shared/dictation/contract";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import { useT } from "../../i18n";
import { dictation } from "../dictation-bridge";

const answer = (result: RewriteTryResult, failed: string) => (result.ok ? <span dir="ltr">{result.text}</span> : failed);

/** A made-up sentence, before and after the service tidied it. */
export function TryIt({ id, apiKey }: { id: RewriteProviderId; apiKey?: string }) {
  const { t } = useT();
  const [result, setResult] = useState<RewriteTryResult | "running">("running");
  const run = useCallback(() => {
    setResult("running");
    void dictation.rewriteTry(id, apiKey).then(setResult, () => setResult({ ok: false }));
  }, [id, apiKey]);
  useEffect(run, [run]);
  return (
    <section className="tdy-try">
      <header>
        <b>{t("tidy.tryIt")}</b>
        <Button loading={result === "running"} onClick={run}>
          {t("tidy.runAgain")}
        </Button>
      </header>
      <span className="tdy-try__label">{t("tidy.before")}</span>
      <p dir="ltr">{TRY_SAMPLE}</p>
      <span className="tdy-try__label">{t("tidy.after")}</span>
      <p className="tdy-try__after" role="status">
        {result === "running" ? t("tidy.checking") : answer(result, t("tidy.tryFailed"))}
      </p>
    </section>
  );
}
