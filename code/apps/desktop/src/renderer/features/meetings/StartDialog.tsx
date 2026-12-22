import { Banner, Button, Icon, IconButton, TextInput } from "@speakkit/ui";
import { useEffect, useRef, useState } from "react";
import type { MeetingTrack } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { LevelMeters, MeetingDialog } from "./parts";
import { StartNotes } from "./StartNotes";
import { rememberDevices, takeState } from "./useMeeting";
import { usePreview } from "./usePreview";

const HEADPHONES_SEEN = "meetings.headphonesSeen";
export function StartDialog({ onClose, onInfo, onDownloadModel }: { onClose(): void; onInfo(): void; onDownloadModel(): void }) {
  const { t, locale } = useT();
  const [title, setTitle] = useState(() => t("meet.defaultTitle", { when: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date()) }));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [modelMissing, setModelMissing] = useState(false);
  const [headphones] = useState(() => !localStorage.getItem(HEADPHONES_SEEN));
  const preview = usePreview(true);
  /** Set by Cancel, Esc and X: a start still in flight is then thrown away. */
  const cancelled = useRef(false);
  const close = () => ((cancelled.current = true), onClose());
  useEffect(() => {
    localStorage.setItem(HEADPHONES_SEEN, "1");
    void window.speakkitTranscripts.settings().then((s) => setModelMissing(!s.model.installed));
  }, []);

  const only: MeetingTrack | undefined = preview && preview.mic !== "ok" ? "others" : preview && !preview.system ? "you" : undefined;
  const nothing = !!preview && preview.mic !== "ok" && !preview.system;

  const ready = !!title.trim() && !!preview && !preview.lowSpace && !nothing;

  async function start() {
    setBusy(true);
    setFailed(false);
    const s = await meetings().start({ title: title.trim(), ...(only && { only }) });
    takeState(s);
    if (preview) rememberDevices(preview.devices);
    if (cancelled.current) {
      if (s.state === "recording") void meetings().stopAndDelete();
      return;
    }
    if (s.state === "recording") return onClose();
    setBusy(false);
    setFailed(true);
  }

  return (
    <MeetingDialog
      open
      onClose={close}
      title={t("meet.record")}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={() => void start()}>
            {t(only === "others" ? "meet.startComputer" : "meet.start")}
          </Button>
        </>
      }
    >
      <IconButton name="info-circle" variant="ghost" size={24} className="meet-dialog__info" label={t("meet.about")} onClick={onInfo} />
      <TextInput label={t("meet.titleLabel")} value={title} maxLength={200} dir="auto" data-autofocus onChange={(e) => setTitle(e.target.value)} onKeyDown={({ key }) => key === "Enter" && ready && !busy && void start()} />
      <LevelMeters levels={preview?.levels ?? { you: 0, others: 0 }} devices={preview?.devices} />
      {headphones ? <p className="meet-hint meet-hint--strong">
          <Icon name="headphones" size={16} />
          {t("meet.headphones")}
        </p> : null}
      <p className="meet-hint">{t("meet.everything")}</p>
      <StartNotes preview={preview} modelMissing={modelMissing} onDownloadModel={onDownloadModel} />
      {failed ? <Banner tone="error">{t("meet.startFailed")}</Banner> : null}
      <p className="meet-hint">{t("meet.stays")}</p>
    </MeetingDialog>
  );
}
