import { Button, Icon, ProgressBar } from "@speakkit/ui";
import type { Detail } from "@speakkit/transcripts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../../i18n";
import { timeLabel } from "./api";
import { shortName } from "./others-name";
import { textProgress, textState } from "./transcript-model";
import type { Playback } from "./usePlayback";

/** True once the page has scrolled past the element: the Transcript line then sticks to the top of the panel. */
function useStuck() {
  const mark = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = mark.current;
    if (!el) return;
    const seen = new IntersectionObserver(([e]) => setStuck(!!e && !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: el.closest(".sk-main") });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return { mark, stuck };
}

type Player = Pick<Playback, "playing" | "sec" | "can" | "pause"> & { play(from?: number): void };

function PlayButton({ audio }: { audio: Player }) {
  const { t } = useT();
  return (
    <Button size="sm" iconLeft={audio.playing ? "player-pause" : "player-play"} disabled={!audio.can} onClick={() => (audio.playing ? audio.pause() : audio.play())}>
      {t(audio.playing ? "meet.page.pause" : "meet.play")}
    </Button>
  );
}

function Making({ doc, waiting }: { doc: Detail; waiting: boolean }) {
  const { t } = useT();
  const percent = textProgress(doc);
  const title = t(waiting ? "meet.waiting" : "meet.making");
  return (
    <div className="mpage-card mpage-making">
      <div>
        <strong role="status">{title}</strong>
        {waiting ? null : <span dir="ltr">{percent}%</span>}
      </div>
      {waiting ? null : <ProgressBar block value={percent} label={title} />}
      <p>{t("meet.page.canClose")}</p>
    </div>
  );
}

function Failed({ id, audio, hasAudio }: { id: string; audio: Player; hasAudio: boolean }) {
  const { t } = useT();
  return (
    <div className="mpage-card mpage-failed">
      <span className="mpage-failed__tile">
        <Icon name="alert-circle" size={18} />
      </span>
      <div className="mpage-failed__text">
        <strong role="status">{t("meet.page.failedTitle")}</strong>
        <p>{t("meet.page.failedSub")}</p>
      </div>
      {hasAudio ? <PlayButton audio={audio} /> : null}
      <Button size="sm" variant="primary" iconLeft="refresh" onClick={() => void window.speakkitTranscripts.resume(id)}>
        {t("meet.retry")}
      </Button>
    </div>
  );
}

/** "Transcript": the words, or why there are none yet. `children` are the lines. */
export function TranscriptSection({
  doc,
  audio,
  others,
  onRenameOthers,
  children,
}: {
  doc: Detail;
  audio: Player;
  /** What the others are called in this meeting. */ others: string;
  onRenameOthers(): void;
  children: ReactNode;
}) {
  const { t } = useT();
  const { mark, stuck } = useStuck();
  const state = textState(doc);
  const hasAudio = doc.audioBytes > 0;
  const position = audio.playing || audio.sec > 0;
  let body = children;
  if (state === "failed") body = <Failed id={doc.id} audio={audio} hasAudio={hasAudio} />;
  else if (state !== "ready") body = <Making doc={doc} waiting={state === "waiting"} />;
  else if (!doc.segments.length) body = <p className="mpage-card mpage-empty">{t("meet.noWords")}</p>;
  return (
    <section className="mpage-transcript">
      <div ref={mark} />
      <div className="mpage-bar" data-stuck={stuck || undefined}>
        <h2>{t("meet.page.transcript")}</h2>
        {position ? <span className="mpage-bar__note">{t("meet.page.position", { at: timeLabel(audio.sec * 1000), total: timeLabel(doc.durationSec * 1000) })}</span> : null}
        {state === "ready" && !hasAudio ? <span className="mpage-bar__note">{t("meet.page.audioDeleted")}</span> : null}
        {state === "ready" && doc.segments.some((s) => s.speaker === "others") ? (
          <Button size="sm" iconLeft="pencil" title={others} data-rename-others onClick={onRenameOthers}>
            {t("meet.page.renameWho", { name: shortName(others) })}
          </Button>
        ) : null}
        {state === "ready" && hasAudio ? <PlayButton audio={audio} /> : null}
      </div>
      {state === "ready" && doc.segments.length ? body : <div className="mpage-tray">{body}</div>}
    </section>
  );
}
