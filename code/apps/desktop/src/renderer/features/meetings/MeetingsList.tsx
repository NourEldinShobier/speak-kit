import { Button, Icon, IconButton, onArrowKeys, TextInput } from "@speakkit/ui";
import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import type { Meeting, MeetingRow } from "../../../shared/meetings/contract";
import type { TFn } from "../../../shared/i18n";
import { useT } from "../../i18n";
import { focusLater, recordButton } from "./focus";
import { byDay, dayName } from "./list-model";
import type { Feedback } from "./MeetingFeedback";
import { HitRow, PastRow, RecordingRow, UnfinishedRow } from "./MeetingListRows";
import { RecordMeetingButton } from "./RecordMeetingButton";
import { useMeeting } from "./useMeeting";
import type { Found } from "./useMeetingRows";

/** The search field appears from this many meetings. */
const SEARCH_FROM = 2;
const arrows = onArrowKeys(".mtg-row__main");

function Search({ query, setQuery, field }: { query: string; setQuery(q: string): void; field: RefObject<HTMLDivElement | null> }) {
  const { t } = useT();
  const input = () => field.current?.querySelector("input");
  useEffect(() => {
    const onPress = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyF") return;
      e.preventDefault();
      field.current?.querySelector("input")?.focus();
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, [field]);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (query) setQuery("");
    else e.currentTarget.blur();
  };
  return (
    <div ref={field} className="mtg-search" role="search">
      <TextInput icon="search" maxLength={200} aria-label={t("meet.search")} placeholder={t("meet.search")} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} />
      {query ? <IconButton name="x" size={24} variant="ghost" label={t("meet.clearSearch")} onClick={() => (setQuery(""), input()?.focus())} /> : null}
    </div>
  );
}

const HOW = [
  { icon: "message", title: "meet.how1", sub: "meet.how1Sub" },
  { icon: "pencil", title: "meet.how2", sub: "meet.how2Sub" },
  { icon: "file-text", title: "meet.how3", sub: "meet.how3Sub" },
] as const;

/** Nothing recorded yet: the one blue button, and what will happen. */
function FirstMeeting() {
  const { t } = useT();
  return (
    <>
      <div className="mtg-tray">
        <div className="mtg-card mtg-first">
          <span className="mtg-first__tile" aria-hidden="true">
            <Icon name="users" size={20} />
          </span>
          <div className="mtg-first__text">
            <h2>{t("meet.first")}</h2>
            <p>{t("meet.firstSub")}</p>
          </div>
          <RecordMeetingButton />
        </div>
      </div>
      <section className="mtg-how">
        <h2>{t("meet.how")}</h2>
        <div className="mtg-tray">
          <ul className="mtg-card">
            {HOW.map((h) => (
              <li key={h.title} className="mtg-step">
                <span className="mtg-row__tile" aria-hidden="true">
                  <Icon name={h.icon} size={18} />
                </span>
                <span className="mtg-row__text">
                  <b className="mtg-row__title">{t(h.title)}</b>
                  <span className="mtg-row__sub">{t(h.sub)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

export interface MeetingsListProps {
  /** null while loading. */
  rows: MeetingRow[] | null;
  unfinished: { list: Meeting[] | null; reload(): void };
  query: string;
  setQuery(q: string): void;
  found: Found | null;
  onOpen(id: string): void;
  say(note: Feedback): void;
}

function Results({ found, clear, onOpen, say }: { found: Found; clear(): void } & Pick<MeetingsListProps, "onOpen" | "say">) {
  const { t } = useT();
  if (!found.hits.length)
    return (
      <div className="mtg-tray">
        <div className="mtg-card mtg-none">
          <span className="mtg-none__tile" aria-hidden="true">
            <Icon name="search" size={20} />
          </span>
          <h2 dir="auto">{t("meet.none", { query: found.query })}</h2>
          <p>{t("meet.noneSub")}</p>
          <Button className="mtg-none__clear" onClick={clear}>
            {t("meet.clearSearch")}
          </Button>
        </div>
      </div>
    );
  const now = Date.now();
  return (
    <div className="mtg-tray" onKeyDown={arrows}>
      <h2 className="mtg-day">{t("meet.results", { n: found.hits.length })}</h2>
      <ul className="mtg-card">
        {found.hits.map((h) => (
          <HitRow key={h.id} row={h} now={now} onOpen={onOpen} say={say} />
        ))}
      </ul>
    </div>
  );
}

function Days({ rows, unfinished, onOpen, say }: { rows: MeetingRow[] } & Pick<MeetingsListProps, "unfinished" | "onOpen" | "say">) {
  const lang = useT();
  const state = useMeeting();
  const left = unfinished.list ?? [];
  const now = Date.now();
  return (
    <div className="mtg-lists" onKeyDown={arrows}>
      {state.state === "recording" || left.length ? (
        <div className="mtg-tray">
          <ul className="mtg-card">
            {state.state === "recording" ? <RecordingRow state={state} onOpen={onOpen} /> : null}
            {left.map((m) => (
              <UnfinishedRow key={m.id} meeting={m} onOpen={onOpen} onChanged={unfinished.reload} say={say} />
            ))}
          </ul>
        </div>
      ) : null}
      {rows.length ? (
        <div className="mtg-tray">
          {byDay(rows).map((d) => (
            <section key={d.day}>
              <h2 className="mtg-day">{dayName(d.day, now, lang)}</h2>
              <ul className="mtg-card">
                {d.rows.map((r) => (
                  <PastRow key={r.id} row={r} onOpen={onOpen} say={say} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The Meetings page itself: past meetings by day, search in titles, words and notes, or the first steps. */
export function MeetingsList({ rows, unfinished, query, setQuery, found, onOpen, say }: MeetingsListProps) {
  const { t } = useT();
  const field = useRef<HTMLDivElement>(null);
  const recording = useMeeting().state === "recording";
  const loading = rows === null || unfinished.list === null;
  const empty = !loading && !recording && !rows.length && !unfinished.list!.length;
  // The last row went away with its focus, and "Record a meeting" moved from the header into the card.
  const wasEmpty = useRef(empty || loading);
  useEffect(() => {
    if (empty && !wasEmpty.current) focusLater(() => (document.activeElement === document.body ? recordButton() : null));
    wasEmpty.current = empty || loading;
  }, [empty, loading]);
  const clear = () => {
    setQuery("");
    field.current?.querySelector("input")?.focus();
  };
  return (
    <div className="mtg" data-testid="meetings">
      <Head empty={empty} loading={loading} recording={recording} />
      {!loading && (rows.length >= SEARCH_FROM || query) ? <Search query={query} setQuery={setQuery} field={field} /> : null}
      <span className="mtg-sr" role="status">
        {announcement(found, t)}
      </span>
      {empty && !query ? <FirstMeeting /> : null}
      {found ? <Results found={found} clear={clear} onOpen={onOpen} say={say} /> : null}
      {!found && !loading ? <Days rows={rows} unfinished={unfinished} onOpen={onOpen} say={say} /> : null}
    </div>
  );
}

/** What a screen reader hears about a search. */
function announcement(found: Found | null, t: TFn): string {
  if (!found) return "";
  return found.hits.length ? t("meet.results", { n: found.hits.length }) : t("meet.none", { query: found.query });
}

function Head({ empty, loading, recording }: { empty: boolean; loading: boolean; recording: boolean }) {
  const { t } = useT();
  return (
    <header className="mtg-head">
      <div>
        <h1>{t("meet.page")}</h1>
        <p>
          <span className={empty ? undefined : "mtg-wide"}>{t("meet.pageLead")}</span>
          {empty ? null : <span className="mtg-narrow">{t("meet.pageLeadShort")}</span>}
        </p>
      </div>
      {empty || loading || recording ? null : <RecordMeetingButton />}
    </header>
  );
}
