import { useState } from "react";
import { Banner, Button, Modal, SettingRow, SettingsSection, Toggle } from "@speakkit/ui";
import type { SettingsView } from "../../../shared/transcripts/contract";
import type { TranscriptsPatch } from "../../../shared/transcripts/settings";
import { attempt, patchTranscripts, transcripts } from "./api";
import { sizeText } from "./model";
import { usePush, useSettingsView } from "./useTranscripts";
import "./transcripts.css";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";

const section = () => ({ title: at("x.trSection"), description: at("x.trSectionSub") });

function DeleteAudioDialog({ open, onClose, onConfirm }: { open: boolean; onClose(): void; onConfirm(): void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={at("x.trDeleteTitle")}
      width={400}
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            {at("vp.cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {at("x.trDeleteAll")}
          </Button>
        </>
      }
    >
      <p className="sk-modal-text" style={{ margin: 0 }}>
        {at("x.trDeleteBody")}
      </p>
    </Modal>
  );
}

function NotesSwitch({ view, patch }: { view: SettingsView; patch(p: TranscriptsPatch): void }) {
  return (
    <SettingRow
      label={at("x.trNotes")}
      description={at("x.trNotesSub")}
      control={<Toggle aria-label={at("x.trNotes")}checked={view.config.notes} onChange={(notes) => patch({ notes })} />}
    />
  );
}

function InUse({ view, onDeleteAudio }: { view: SettingsView; onDeleteAudio(): void }) {
  const s = view.storage;
  return (
    <>
      <SettingRow
        className="lm-row--control"
        label={at("x.trInUse")}
        description={at("x.trUse", { count: s.count, size: `\u2066${sizeText(s.audioBytes)}\u2069` })}
        control={
          s.audioBytes > 0 && (
            <Button variant="danger" onClick={onDeleteAudio}>
              {at("x.trDeleteAll")}
            </Button>
          )
        }
      />
    </>
  );
}

/** Settings > Storage > Transcripts: whether notes are written, and what is in use. */
export function TranscriptSettings() {
  const { tick } = usePush();
  const { view, set, failed } = useSettingsView(tick);
  const [asking, setAsking] = useState(false);
  const save = (p: TranscriptsPatch) => void attempt(patchTranscripts(p)).then((r) => r && set(r));
  if (!view) {
    return <SettingsSection {...section()}>{failed ? <Banner tone="error">{at("x.trLoadError")}</Banner> : <SettingRow label={at("x.loading")} />}</SettingsSection>;
  }
  return (
    <>
      <SettingsSection {...section()}>
        <NotesSwitch view={view} patch={save} />
        <InUse view={view} onDeleteAudio={() => setAsking(true)} />
      </SettingsSection>
      <DeleteAudioDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          void transcripts.deleteAllAudio().then(() => transcripts.settings().then(set));
        }}
      />
    </>
  );
}
