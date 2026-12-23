import { useState } from "react";
import { Button, Segmented, SettingRow } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { dictation, patchDictation } from "./api";
import { downloadPct } from "./StatusCard";

const sizeText = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

/** Fast or Accurate. A model that is not installed is offered with its size first; the chosen one keeps working meanwhile. */
export function SpeechQuality({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const [asked, setAsked] = useState<string | null>(null);
  const pick = (tag: string) => s.models.find((m) => m.tag === tag && !m.more) ?? s.models.find((m) => m.tag === tag);
  const none = !s.models.some((m) => m.installed);
  const pct = downloadPct(s);
  const chosen = s.models.find((m) => m.selected);
  const fallback = none ? pick("Fast") : undefined;
  const get = asked ? pick(asked) : fallback;
  const choose = (tag: string) => {
    const m = pick(tag);
    setAsked(m && !m.installed ? tag : null);
    if (m?.installed) void patchDictation({ model: m.id });
  };
  return (
    <div data-testid="speech-quality">
      <SettingRow
        className="lm-row--control"
        label={t("dp.quality")}
        description={pct !== null ? t("dp.downloading", { pct }) : t(none ? "dp.noModelHint" : "dp.qualitySub")}
        control={
          <span className="dict-status__acts">
            {get && !get.installed && !get.progress && (
              <Button iconLeft="download" onClick={() => void dictation.downloadModel(get.id)}>
                {t("dp.getSize", { size: sizeText(get.bytes) })}
              </Button>
            )}
            <Segmented
              label={t("dp.quality")}
              value={asked ?? chosen?.tag ?? ""}
              onChange={choose}
              items={[
                { id: "Fast", label: t("dp.fast") },
                { id: "Accurate", label: t("dp.accurate") },
              ].filter((i) => pick(i.id))}
            />
          </span>
        }
      />
    </div>
  );
}
