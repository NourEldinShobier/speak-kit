import { Button, Icon } from "@speakkit/ui";
import type { MeetingState, MeetingTrack } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { timeLabel } from "./api";
import { litBlocks } from "./parts";
import { recordingDevices, useMeetingLevels } from "./useMeeting";

export type Recording = Extract<MeetingState, { state: "recording" }>;

const FULL = litBlocks(1);
/** Blocks per level in a wide and in a narrow window; the CSS shows one of the two. */
const BARS = [14, 5];

/** Redraws about 10 times a second, so it stands alone. */
function Level({ track, silent, device }: { track: MeetingTrack; silent: boolean; device: string | undefined }) {
  const { t } = useT();
  const part = litBlocks(useMeetingLevels()[track]) / FULL;
  const label = t(track === "you" ? "meet.you" : "meet.computer");
  return (
    <div
      className="meet-level"
      data-silent={silent || undefined}
      title={device ? `${label}: ${device}` : label}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(part * 100)}
    >
      <Icon name={track === "you" ? "microphone" : "volume"} size={16} />
      <span className="meet-level__name">{label}</span>
      {BARS.map((blocks) => (
        <span key={blocks} className="meet-level__bar" data-blocks={blocks}>
          {Array.from({ length: blocks }, (_, i) => (
            <i key={i} data-on={i < Math.round(part * blocks) || undefined} />
          ))}
        </span>
      ))}
    </div>
  );
}

/** Dot, time, both levels and Stop. `live`: false once the recording is ending. */
export function RecordingStrip({ s, live, onStop }: { s: Recording; live: boolean; onStop(): void }) {
  const { t } = useT();
  const devices = s.devices ?? recordingDevices();
  return (
    <div className="meet-strip">
      <span className="meet-strip__now">
        {live ? (
          <>
            <i className="meet-dot" />
            {t("meet.rec.word")}
          </>
        ) : null}
        <time dir="ltr">{timeLabel(s.elapsedMs)}</time>
      </span>
      <span className="meet-strip__levels">
        <Level track="you" silent={s.silent.you} device={devices?.you} />
        <Level track="others" silent={s.silent.others} device={devices?.others} />
      </span>
      <Button variant="danger" iconLeft="player-stop" className="meet-strip__stop" loading={!live} disabled={!live} onClick={onStop}>
        {t("meet.stop")}
      </Button>
    </div>
  );
}
