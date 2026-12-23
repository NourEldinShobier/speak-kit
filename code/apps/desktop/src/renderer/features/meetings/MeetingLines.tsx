import { Icon, IconButton } from "@speakkit/ui";
import type { Segment } from "@speakkit/transcripts";
import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useT } from "../../i18n";
import { meetings, timeLabel } from "./api";
import { focusLater } from "./focus";
import { lineElement } from "./useFollow";

interface LineProps {
  id: string;
  index: number;
  segment: Segment;
  /** The name of the others in this meeting. */
  others: string;
  /** This line is being played. */
  on: boolean;
  /** Without it the time is plain text. */
  onPlay: ((sec?: number) => void) | undefined;
  onSaved(): void;
}

const speakerName = (speaker: Segment["speaker"], you: string, others: string): string => {
  if (speaker === "you") return you;
  return speaker ? others : "";
};

/** A line being edited: leaving the field or Enter saves, Esc restores, and the keys give the focus back to the pencil. */
function LineField({ draft, onDraft, onEnd, row }: { draft: string; onDraft(text: string): void; onEnd(save: boolean): void; row: RefObject<HTMLDivElement | null> }) {
  const { t } = useT();
  return (
    <textarea
      className="mline__edit"
      dir="auto"
      autoFocus
      aria-label={t("meet.editLine")}
      value={draft}
      maxLength={5000}
      onChange={(e) => onDraft(e.target.value)}
      onBlur={() => onEnd(true)}
      onKeyDown={(e) => {
        // Enter also ends a word in Japanese or Chinese input.
        if (e.nativeEvent.isComposing || (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey))) return;
        e.preventDefault();
        onEnd(e.key === "Enter");
        focusLater(() => row.current?.querySelector<HTMLElement>(".mline__pencil"));
      }}
    />
  );
}

/** The arrows go to the same control of the line above or below. */
function focusNeighbour(e: KeyboardEvent<HTMLDivElement>, index: number, isTime: boolean) {
  e.preventDefault();
  const next = lineElement(e.currentTarget, index + (e.key === "ArrowUp" ? -1 : 1));
  next?.querySelector<HTMLElement>(isTime ? "button.mline__time" : ".mline__pencil")?.focus();
}

const Line = memo(function Line({ id, index, segment, others, on, onPlay, onSaved }: LineProps) {
  const { t } = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  const who = speakerName(segment.speaker, t("meet.you"), others);
  const time = timeLabel(segment.start * 1000);
  const edit = () => {
    closed.current = false;
    setDraft(segment.text);
  };
  const end = (save: boolean) => {
    // Enter and Esc take the field away, which also blurs it.
    if (closed.current) return;
    closed.current = true;
    setDraft(null);
    const text = draft?.trim();
    if (save && text && text !== segment.text) void meetings().editLine(id, index, text).then(onSaved);
  };
  return (
    <div ref={row} role="listitem" className="mline" data-line={index} data-on={on || undefined} aria-current={on || undefined}>
      {onPlay ? (
        <button type="button" className="mline__time" aria-label={t("meet.page.playFrom", { time })} onClick={() => onPlay(segment.start)}>
          <span dir="ltr">{time}</span>
          <Icon name={on ? "volume" : "player-play"} size={12} />
        </button>
      ) : (
        <span className="mline__time" dir="ltr">
          {time}
        </span>
      )}
      <span className="mline__who" data-you={segment.speaker === "you" || undefined} title={who} dir="auto">
        {who}
      </span>
      {draft === null ? (
        // A click on the words edits them; keyboard users have the pencil button.
        <span className="mline__text" dir="auto" onClick={() => !window.getSelection()?.toString() && edit()}>
          {segment.text}
        </span>
      ) : (
        <LineField draft={draft} onDraft={setDraft} onEnd={end} row={row} />
      )}
      <IconButton name="pencil" variant="ghost" size={24} className="mline__pencil" label={t("meet.editLine")} onClick={edit} />
    </div>
  );
});

/** The browser skips whole parts outside the window: with thousands of lines side by side, scrolling is not smooth. */
const PART = 50;

interface PartProps extends Pick<LineProps, "id" | "others" | "onPlay" | "onSaved"> {
  from: number;
  segments: readonly Segment[];
  /** The number of the line being played, if it is in this part; else -1. */
  on: number;
}

const Part = memo(function Part({ from, segments, on, ...line }: PartProps) {
  return (
    <div role="presentation" className="mlines__part">
      {segments.slice(from, from + PART).map((s, i) => (
        <Line key={`${from + i}:${s.start}`} index={from + i} segment={s} on={from + i === on} {...line} />
      ))}
    </div>
  );
});

export interface MeetingLinesProps {
  ref: RefObject<HTMLDivElement | null>;
  id: string;
  segments: readonly Segment[];
  others: string;
  /** The recording is an hour or longer: its times need more room. */
  long: boolean;
  /** The line at the place in the recording that is heard, or was heard before Pause; -1 for none. */
  line: number;
  playing: boolean;
  /** Plays from a second, or goes on after Pause. Left out when nothing can be played. */
  onPlay: ((sec?: number) => void) | undefined;
  onPause(): void;
  onSaved(): void;
}

/** The words, line by line. Drawn again only when a line changes or another one is played, not with every tick of the player. */
export const MeetingLines = memo(function MeetingLines({ ref, id, segments, others, long, line, playing, onPlay, onPause, onSaved }: MeetingLinesProps) {
  const { t } = useT();
  const names = useRef<HTMLSpanElement>(null);
  const [whoPx, setWhoPx] = useState<number>();
  const you = t("meet.you");
  // Each line is laid out on its own, so the column of names is measured once for all.
  useLayoutEffect(() => setWhoPx(names.current?.offsetWidth), [you, others]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const from = e.target as HTMLElement;
    const row = from.closest<HTMLElement>(".mline");
    if (!row || from.matches("textarea")) return;
    const isTime = from.matches("button.mline__time");
    const index = Number(row.dataset["line"]);
    if (e.key === "ArrowUp" || e.key === "ArrowDown") focusNeighbour(e, index, isTime);
    else if (e.key === " " && isTime) {
      e.preventDefault();
      if (e.repeat) return;
      if (playing) onPause();
      else if (index === line) onPlay?.();
      else onPlay?.(segments[index]?.start);
    }
  }

  return (
    <div className="mpage-tray">
      <span ref={names} className="mline__who mlines__names" aria-hidden="true">
        <span>{you}</span>
        <span>{others}</span>
      </span>
      <div ref={ref} role="list" className="mlines" data-long={long || undefined} style={whoPx ? { ["--who" as string]: `${whoPx}px` } : undefined} onKeyDown={onKeyDown}>
        {Array.from({ length: Math.ceil(segments.length / PART) }, (_, i) => i * PART).map((from) => (
          <Part key={from} from={from} segments={segments} on={playing && line >= from && line < from + PART ? line : -1} id={id} others={others} onPlay={onPlay} onSaved={onSaved} />
        ))}
      </div>
    </div>
  );
});
