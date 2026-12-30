import { Banner, Button, Icon, IconButton, Modal, TextInput } from "@speakkit/ui";
import { type FocusEvent, useEffect, useRef, useState } from "react";
import type { MeetingTrack } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { meetingDate } from "./date";
import { LevelMeters } from "./parts";
import { StartNotes } from "./StartNotes";
import { TellOthers } from "./TellOthers";
import { rememberDevices, takeState } from "./useMeeting";
import { usePreview } from "./usePreview";
import "./meeting-recording.css";

const HEADPHONES_SEEN = "meetings.headphonesSeen";
type Preview = ReturnType<typeof usePreview>;

/** Which single track is left when one side cannot record, and whether neither can. */
function trackChoice(preview: Preview) {
  const noSystem: MeetingTrack | undefined = preview && !preview.system ? "you" : undefined;
  const only: MeetingTrack | undefined = preview && preview.mic !== "ok" ? "others" : noSystem;
  const nothing = !!preview && preview.mic !== "ok" && !preview.system;

  return { only, nothing };
}

interface StartDeps {
  title: string;
  only: MeetingTrack | undefined;
  preview: Preview;
  onStarted(): void;
  onClose(): void;
}

function useStart({ title, only, preview, onStarted, onClose }: StartDeps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Set by Cancel, Esc and X: a start still in flight is then thrown away. */
  const cancelled = useRef(false);
  const close = () => ((cancelled.current = true), onClose());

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
    if (s.state === "recording") return onStarted();
    setBusy(false);
    setFailed(true);
  }

  return { busy, failed, start, close };
}

/** The headphones tip shows once; the speech model is checked when the dialog opens. */
function useFirstOpen() {
  const [modelMissing, setModelMissing] = useState(false);
  const [headphones] = useState(() => !localStorage.getItem(HEADPHONES_SEEN));
  useEffect(() => {
    localStorage.setItem(HEADPHONES_SEEN, "1");
    void window.speakkitTranscripts.settings().then((s) => setModelMissing(!s.model.installed));
  }, []);
  return { modelMissing, headphones };
}

/** The made-up title is selected when the dialog opens, so typing replaces it; later clicks set the cursor as usual. */
function useSelectOnce() {
  const selected = useRef(false);
  return (e: FocusEvent<HTMLInputElement>) => {
    if (!selected.current) e.target.select();
    selected.current = true;
  };
}

function HeadphonesTip() {
  const { t } = useT();
  return (
    <p className="meet-hint meet-hint--strong">
      <Icon name="headphones" size={16} />
      {t("meet.headphones")}
    </p>
  );
}

export function StartDialog({ onClose, onStarted, onInfo, onDownloadModel }: { onClose(): void; onStarted(): void; onInfo(): void; onDownloadModel(): void }) {
  const { t, locale } = useT();
  const [title, setTitle] = useState(() => t("meet.defaultTitle", { when: meetingDate(locale, new Date()) }));
  const preview = usePreview(true);
  const { modelMissing, headphones } = useFirstOpen();
  const selectOnce = useSelectOnce();
  const { only, nothing } = trackChoice(preview);

  const ready = !!title.trim() && !!preview && !preview.lowSpace && !nothing;
  const { busy, failed, start, close } = useStart({ title, only, preview, onStarted, onClose });

  return (
    <Modal
      open
      width={400}
      className="meet-dialog"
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
      <TextInput
        label={t("meet.titleLabel")}
        value={title}
        maxLength={200}
        dir="auto"
        data-autofocus
        onFocus={selectOnce}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && ready && !busy && void start()}
      />
      <LevelMeters levels={preview?.levels ?? { you: 0, others: 0 }} devices={preview?.devices} />
      {headphones ? <HeadphonesTip /> : null}
      <p className="meet-hint">{t("meet.everything")}</p>
      <StartNotes preview={preview} modelMissing={modelMissing} onDownloadModel={onDownloadModel} />
      {failed ? <Banner tone="error">{t("meet.startFailed")}</Banner> : null}
      <TellOthers />
      <p className="meet-hint">{t("meet.stays")}</p>
    </Modal>
  );
}
