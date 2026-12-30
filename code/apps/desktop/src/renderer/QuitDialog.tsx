import { Button, Icon, Modal } from "@speakkit/ui";
import { useState } from "react";
import type { AppState } from "../shared/ipc";
import { exportRunning } from "../shared/export";
import { useT } from "./i18n";
import { flushNotes, useHasNotes, useMeeting } from "./features/meetings";
import { api } from "./ui";

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl className="sk-detail" data-testid="quit-list">
    {rows.map(([a, b]) => (
      <div key={a}>
        <dt>{a}</dt>
        <dd>{b}</dd>
      </div>
    ))}
  </dl>
);

/** "Quit while recording?": what is recorded is kept and can be recovered. `rows`: what else stops. */
function MeetingQuitDialog({ open, rows, onClose }: { open: boolean; rows: [string, string][]; onClose(): void }) {
  const { t } = useT();
  const s = useMeeting();
  // Also what was typed a moment ago, so the question below knows about it.
  useState(flushNotes);
  const hasNotes = useHasNotes(s.state === "recording" ? s.meetingId : undefined);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("meet.quitTitle")}
      width={400}
      className="sk-quit-dialog"
      footer={
        <>
          <Button onClick={() => (flushNotes(), api.quit())}>{t("meet.quitStop")}</Button>
          <Button variant="primary" data-autofocus onClick={onClose}>
            {t("meet.keepRecording")}
          </Button>
        </>
      }
    >
      <p className="sk-modal-text" style={{ margin: 0 }}>
        {t(hasNotes ? "meet.quitNotes" : "meet.quitBody")}
      </p>
      {rows.length ? <Rows rows={rows} /> : null}
    </Modal>
  );
}

function quitSubKey(recording: boolean, reading: boolean, exporting: boolean) {
  if (reading) return exporting ? "quit.subBoth" : "quit.subReading";
  if (exporting) return "quit.subExport";
  return recording ? "quit.subRecording" : "quit.leadIdle";
}

/** Quit confirmation (K13): what stops and what that costs. Quit is neutral; "Keep working" is primary and takes the focus. A running meeting has its own question. */
export function QuitDialog({ s, open, playing, recording, onClose }: { s: AppState; open: boolean; playing: boolean; recording: boolean; onClose(): void }) {
  const { t } = useT();
  const reading = s.reader.status === "playing" || s.reader.status === "preparing" || s.reader.status === "paused" || playing;
  const exporting = s.exports.some(exportRunning);
  const rows: [string, string][] = [];
  if (recording) rows.push([t("quit.rowRecording"), t("quit.rowRecordingBody")]);
  if (reading) rows.push([t("quit.rowReading"), t("quit.rowReadingBody")]);
  if (exporting) rows.push([t("quit.rowExport"), t("quit.rowExportBody")]);
  if (s.meetingRecording) return <MeetingQuitDialog open={open} rows={rows} onClose={onClose} />;
  const sub = t(quitSubKey(recording, reading, exporting));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("quit.title")}
      sub={sub}
      iconTone="orange"
      width={480}
      className="sk-quit-dialog"
      icon={<Icon name="alert-circle" size={20} />}
      footer={
        <>
          <Button onClick={() => api.quit()}>{t("quit.quit")}</Button>
          <Button variant="primary" data-autofocus onClick={onClose}>
            {t("quit.keepWorking")}
          </Button>
        </>
      }
    >
      {rows.length ? (
        <dl className="sk-detail" data-testid="quit-list">
          {rows.map(([a, b]) => (
            <div key={a}>
              <dt>{a}</dt>
              <dd>{b}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Modal>
  );
}
