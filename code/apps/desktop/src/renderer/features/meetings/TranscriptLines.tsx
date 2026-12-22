import { IconButton } from "@speakkit/ui";
import type { Segment } from "@speakkit/transcripts";
import { useState } from "react";
import { useT } from "../../i18n";
import { meetings, timeLabel } from "./api";

function Line({ id, index, segment, onSaved }: { id: string; index: number; segment: Segment; onSaved(): void }) {
  const { t } = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const who = segment.speaker ? t(segment.speaker === "you" ? "meet.you" : "meet.others") : "";
  function save() {
    const text = draft?.trim();
    setDraft(null);
    if (text && text !== segment.text) void meetings().editLine(id, index, text).then(onSaved);
  }
  return (
    <li className="meet-line">
      <span className="meet-line__time">{timeLabel(segment.start * 1000)}</span>
      <span className={`meet-line__who${segment.speaker === "you" ? " meet-line__who--you" : ""}`}>{who}</span>
      {draft === null ? (
        // a click on the words edits them; keyboard users have the pencil button
        <span className="meet-line__text" dir="auto" onClick={() => !window.getSelection()?.toString() && setDraft(segment.text)}>
          {segment.text}
        </span>
      ) : (
        <textarea
          className="meet-line__edit"
          dir="auto"
          autoFocus
          aria-label={t("meet.editLine")}
          value={draft}
          rows={2}
          maxLength={5000}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Escape") setDraft(null);
            else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
          }}
        />
      )}
      <IconButton name="pencil" variant="ghost" size={24} className="meet-line__pencil" label={t("meet.editLine")} onClick={() => setDraft(segment.text)} />
    </li>
  );
}

export function TranscriptLines({ id, segments, onSaved }: { id: string; segments: readonly Segment[]; onSaved(): void }) {
  return (
    <ul className="meet-lines">
      {segments.map((s, i) => (
        <Line key={`${i}:${s.start}`} id={id} index={i} segment={s} onSaved={onSaved} />
      ))}
    </ul>
  );
}
