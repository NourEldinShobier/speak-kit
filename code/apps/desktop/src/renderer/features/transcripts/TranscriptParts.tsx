import { useMemo, useState } from "react";
import { clock, type Detail, type Match } from "@speakkit/transcripts/pure";
import { Button, DropdownMenu, DropdownMenuItem, IconButton, TextInput } from "@speakkit/ui";
import { transcripts } from "./api";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import "../../../shared/i18n/packs/meetings";
import { matchText, pieces } from "./model";

export const PAGE = 400;

function Title({ detail, onSaved }: { detail: Detail; onSaved(): void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(detail.title);
  const save = async () => {
    await transcripts.rename(detail.id, text);
    setEditing(false);
    onSaved();
  };
  if (!editing) {
    return (
      <h1 className="tr-title">
        <span>{detail.title}</span>
        <IconButton
          name="pencil"
          label={at("trs.rename")}
          size={28}
          variant="secondary"
          onClick={() => {
            setText(detail.title);
            setEditing(true);
          }}
        />
      </h1>
    );
  }
  return (
    <form
      className="tr-title tr-title--edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <TextInput
        autoFocus
        onFocus={(e) => e.target.select()}
        aria-label={at("trs.title")}
        value={text}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
      />
      <Button type="submit" variant="primary" disabled={!text.trim()}>
        {at("wd.save")}
      </Button>
      <Button onClick={() => setEditing(false)}>{at("vp.cancel")}</Button>
    </form>
  );
}

interface LinesProps {
  detail: Detail;
  query: string;
  matches: Match[];
  current: number;
  limit: number;
  setLimit(n: number): void;
}

export function Lines({ detail, query, matches, current, limit, setLimit }: LinesProps) {
  const perSegment = useMemo(() => {
    const m = new Map<number, { from: number; to: number; n: number }[]>();
    matches.forEach((x, n) => m.set(x.segment, [...(m.get(x.segment) ?? []), { from: x.from, to: x.to, n }]));
    return m;
  }, [matches]);
  return (
    <>
      <ol className="lm-card tr-lines" aria-label={at("x.trSection")} data-query={query || undefined}>
        {detail.segments.slice(0, limit).map((s, i) => {
          const ranges = perSegment.get(i) ?? [];
          return (
            <li key={i} className="tr-line" data-seg={i} data-current={ranges.some((r) => r.n === current) || undefined}>
              <span className="tr-line__time">{clock(s.start)}</span>
              <span className="tr-line__text">
                {pieces(s.text, ranges, ranges[0]?.n ?? 0).map((p, k) =>
                  p.hit ? (
                    <mark key={k} className="tr-mark" data-current={p.n === current || undefined}>
                      {p.text}
                    </mark>
                  ) : (
                    p.text
                  ),
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {detail.segments.length > limit ? (
        <p className="tr-foot">
          Showing the first {limit} of {detail.segments.length} lines.{" "}
          <Button size="sm" onClick={() => setLimit(limit + PAGE)}>
            {at("trs.showMore")}
          </Button>
        </p>
      ) : null}
    </>
  );
}

interface FindProps {
  query: string;
  setQuery(q: string): void;
  current: number;
  total: number;
  onStep(by: number): void;
}

/** Search inside the transcript, with previous and next. */
export function Find({ query, setQuery, current, total, onStep }: FindProps) {
  return (
    <div className="tr-find">
      <TextInput icon="search" aria-label={at("trs.searchIn")} placeholder={at("trs.searchIn")} value={query} onChange={(e) => setQuery(e.target.value)} className="tr-find__field" />
      {query.trim() ? (
        <span className="tr-find__count" role="status">
          {matchText(current, total)}
        </span>
      ) : null}
      <IconButton name="chevron-up" label={at("trs.prev")} size={36} variant="secondary" disabled={total === 0} onClick={() => onStep(-1)} />
      <IconButton name="chevron-down" label={at("trs.next")} size={36} variant="secondary" disabled={total === 0} onClick={() => onStep(1)} />
    </div>
  );
}

interface HeadProps {
  detail: Detail;
  facts: string;
  onChanged(): void;
  onDelete(): void;
  onCopy(): void;
  onExport(kind: "txt" | "md"): void;
}

/** Title with Rename and the delete button, and the facts line with Delete audio. */
export function Head({ detail: d, facts, onChanged, onDelete, onCopy, onExport }: HeadProps) {
  const hasText = d.kind === "file" && d.status === "done" && d.segments.length > 0;
  return (
    <div className={d.title.length > 34 ? "tr-head tr-head--under" : "tr-head"}>
        <Title detail={d} onSaved={onChanged} />
      <p className="tr-facts">
        {facts}.{" "}
        {d.audioBytes > 0 ? (
          <button type="button" className="tr-link" onClick={() => void transcripts.deleteAudio(d.id).then(onChanged)}>
            {at("trs.deleteAudio")}
          </button>
        ) : null}
      </p>
      <div className="tr-head__acts">
        {hasText ? (
          <>
            <Button iconLeft="copy" onClick={onCopy}>
              {at("meet.copyText")}
            </Button>
            <DropdownMenu
              className="tr-export-menu"
              trigger={
                <Button iconLeft="file-text" data-export="">
                  {at("meet.export")}
                </Button>
              }
            >
              <DropdownMenuItem icon="copy" onSelect={onCopy}>
                {at("meet.copyText")}
              </DropdownMenuItem>
              <DropdownMenuItem icon="file-text" onSelect={() => onExport("txt")}>
                {at("meet.asTxt")}
              </DropdownMenuItem>
              <DropdownMenuItem icon="file-text" onSelect={() => onExport("md")}>
                {at("meet.asMd")}
              </DropdownMenuItem>
            </DropdownMenu>
          </>
        ) : null}
        <IconButton name="trash" label={at("hp.delete")} size={36} variant="secondary" onClick={onDelete} />
      </div>
    </div>
  );
}
