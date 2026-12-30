import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Button, Select, SettingRow, SettingsSection } from "@speakkit/ui";
import type { StorageInfo } from "../../../shared/ipc";
import type { StorageItem } from "../../../shared/storage-items";
import { api, formatBytes } from "../../ui";
import { patchDictation, useDictation } from "../dictation-bridge";
import { RETENTION_OPTIONS } from "../dictation/model";
import { rowAttr } from "./focus";
import { storageParts, storageTotal } from "./page-model";
import { FreeSpaceDialog } from "./FreeSpaceDialog";
import "../../../shared/i18n/packs/meetings";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

// Transcript settings load with the transcripts feature, which is rarely needed.
const TranscriptSettings = lazy(() => import("../transcripts").then((m) => ({ default: m.TranscriptSettings })));

function useStorage() {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [items, setItems] = useState<StorageItem[]>([]);
  const load = useCallback(() => {
    void api.storage().then(setInfo, () => {});
    void api.storageItems().then(setItems, () => {});
  }, []);
  useEffect(() => load(), [load]);
  return { info, items, load };
}

/** Number and unit isolated as left to right, so right-to-left text does not turn "4.1 GB" into "GB 4.1". */
const sizeLtr = (bytes: number) => `\u2066${formatBytes(bytes)}\u2069`;

function KeepRow() {
  const { t } = useT();
  const retention = useDictation()?.settings.retention ?? "7d";
  return (
    <SettingRow
      className="lm-row--control"
      label={t("s.privacy.keep")}
      description={t("s.privacy.keepHint")}
      control={<Select label={t("s.privacy.keep")} value={retention} onChange={(r) => void patchDictation({ retention: r as typeof retention })} options={RETENTION_OPTIONS} />}
    />
  );
}

/** Meeting audio has its own line: it is not counted in "used", and only the Meetings page deletes it. */
function MeetingAudioRow({ onOpen }: { onOpen(): void }) {
  const { t } = useT();
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    const load = () =>
      void window.speakkitTranscripts?.settings().then(
        (v) => setBytes(v.storage.meetings.audioBytes),
        () => {},
      );
    load();
    return window.speakkitTranscripts?.onPush(load);
  }, []);
  return (
    <SettingRow
      className="lm-row--control"
      label={bytes === null ? t("s.store.measuring") : t("meet.audioRow", { size: sizeLtr(bytes) })}
      description={t("meet.audioRowSub")}
      control={
        <Button size="sm" onClick={onOpen}>
          {t("meet.openMeetings")}
        </Button>
      }
    />
  );
}

/** The "Stored on this computer" part of Privacy: history retention, what is used, the button that frees it, meeting audio, and the transcript settings. */
export function StorageSection({ onOpenMeetings }: { onOpenMeetings(): void }) {
  const { t } = useT();
  const { info, items, load } = useStorage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsSection title={t("s.privacy.stored")}>
        <KeepRow />
        <SettingRow
          {...rowAttr("storage/models")}
          className="lm-row--control"
          label={info ? t("s.store.used", { size: sizeLtr(storageTotal(info)) }) : t("s.store.measuring")}
          description={info ? t("s.store.parts", storageParts(info, items, sizeLtr)) : undefined}
          control={
            <Button disabled={!info} onClick={() => setOpen(true)}>
              {t("s.store.free")}
            </Button>
          }
        />
        <MeetingAudioRow onOpen={onOpenMeetings} />
      </SettingsSection>
      <Suspense fallback={null}>
        <TranscriptSettings />
      </Suspense>
      <FreeSpaceDialog open={open} onClose={() => setOpen(false)} onChanged={load} />
    </>
  );
}
