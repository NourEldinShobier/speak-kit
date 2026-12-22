import { Button, Icon, Modal } from "@speakkit/ui";
import type { AppState } from "../shared/ipc";
import { exportRunning } from "../shared/export";
import { useT } from "./i18n";
import { api } from "./ui";

/** Quit confirmation (K13): what stops and what that costs. Quit is neutral; "Keep working" is primary and takes the focus. */
export function QuitDialog({ s, open, playing, recording, onClose }: { s: AppState; open: boolean; playing: boolean; recording: boolean; onClose(): void }) {
  const { t } = useT();
  const reading = s.reader.status === "playing" || s.reader.status === "preparing" || s.reader.status === "paused" || playing;
  const exporting = s.exports.some(exportRunning);
  const rows: [string, string][] = [];
  const meeting = !!s.meetingRecording;
  if (meeting) rows.push([t("quit.rowMeeting"), t("quit.rowMeetingBody")]);
  if (recording) rows.push([t("quit.rowRecording"), t("quit.rowRecordingBody")]);
  if (reading) rows.push([t("quit.rowReading"), t("quit.rowReadingBody")]);
  if (exporting) rows.push([t("quit.rowExport"), t("quit.rowExportBody")]);
  const sub = meeting ? t("quit.subMeeting") : recording && !reading && !exporting ? t("quit.subRecording") : reading && exporting ? t("quit.subBoth") : reading ? t("quit.subReading") : exporting ? t("quit.subExport") : t("quit.leadIdle");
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
