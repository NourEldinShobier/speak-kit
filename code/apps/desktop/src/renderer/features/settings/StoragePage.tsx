import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Button, SettingRow, SettingsSection } from "@speakkit/ui";
import type { StorageInfo } from "../../../shared/ipc";
import { api, cleanError, formatBytes } from "../../ui";
import { rowAttr } from "./focus";
import { IconRow } from "./IconRow";
import { storageSizes, storageTotal } from "./page-model";
import { DeleteDownloadsDialog, type DeletePhase } from "./DeleteDownloadsDialog";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

// Transcript settings load with the transcripts feature, which is rarely needed.
const TranscriptSettings = lazy(() => import("../transcripts").then((m) => ({ default: m.TranscriptSettings })));

const share = (n: number, total: number) => (total ? `${(n / total) * 100}%` : "0%");

function useDeleteFlow(reload: () => void) {
  const [phase, setPhase] = useState<DeletePhase>({ step: "closed" });
  const remove = () => {
    setPhase({ step: "working" });
    api
      .deleteDownloads()
      .then(
        (report) => setPhase({ step: "done", report }),
        (e) => setPhase({ step: "failed", message: cleanError(e) }),
      )
      .finally(reload);
  };
  return { phase, setPhase, remove };
}

/** The Storage part of Privacy and storage: what is used, the button that frees it, and the transcript settings. */
export function StorageSection() {
  const { t } = useT();
  const [st, setSt] = useState<StorageInfo | null>(null);
  const load = useCallback(() => api.storage().then(setSt, () => {}), []);
  useEffect(() => void load(), [load]);
  const { phase, setPhase, remove } = useDeleteFlow(load);
  const total = st ? storageTotal(st) : 0;
  const parts = st ? [st.modelsBytes, st.cacheBytes, st.logsBytes, st.otherBytes] : [];
  return (
    <>
      <SettingsSection title={t("s.store.title")}>
        <IconRow
          {...rowAttr("storage/models")}
          icon="download"
          tint="blue"
          label={st ? t("s.store.used", { size: formatBytes(total) }) : t("s.store.measuring")}
          description={st ? t("s.store.breakdown", storageSizes(st, formatBytes)) : ""}
          control={
            <Button disabled={!st} onClick={() => setPhase({ step: "confirm" })}>
              {t("s.store.free")}
            </Button>
          }
        />
        <div className="sk-pad" data-testid="storage-bar">
          <div className="sk-bar">
            {parts.map((n, i) => (
              <i key={i} style={{ width: share(n, st?.diskBytes || total), minWidth: n ? 3 : 0 }} />
            ))}
          </div>
        </div>
      </SettingsSection>
      <Suspense fallback={null}>
        <TranscriptSettings />
      </Suspense>
      {st ? <DeleteDownloadsDialog phase={phase} storage={st} onConfirm={remove} onClose={() => setPhase({ step: "closed" })} /> : null}
    </>
  );
}

/** Where the downloads live, shown in the page's details fold. */
export function StorageFolder() {
  const { t } = useT();
  const [dir, setDir] = useState<string>();
  useEffect(() => void api.storage().then((st) => setDir(st.modelsDir), () => {}), []);
  return (
    <SettingsSection title={t("s.store.folder")} description={dir}>
      <SettingRow label={t("s.store.speechModels")} description={t("s.store.speechModelsHint")} />
    </SettingsSection>
  );
}
