import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { findMatches, type Detail } from "@speakkit/transcripts/pure";
import { Banner, Button, EmptyState, Icon, Skeleton } from "@speakkit/ui";
import type { Saved } from "../../../shared/meetings/contract";
import type { Push, SettingsView } from "../../../shared/transcripts/contract";
import { transcripts } from "./api";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import "../../../shared/i18n/packs/meetings";
import { MeetingToast } from "../meetings";
import { dateText, lengthText } from "./model";
import { ChapterList, SummaryCard } from "./TranscriptNotes";
import { Find, Head, Lines, PAGE } from "./TranscriptParts";

interface Props {
  id: string;
  push: Push;
  settings: SettingsView | null;
  onBack(): void;
  /** Delete was pressed: the page asks for confirmation. */
  onDelete(r: { id: string; title: string }): void;
}

type Loaded = { state: "loading" } | { state: "error" } | { state: "gone" } | { state: "ready"; detail: Detail };

/** The transcript, fetched again whenever main says something changed (progress, a rename, audio deleted). */
function useDetail(id: string, tick: number): { loaded: Loaded; reload(): void } {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    transcripts.get(id).then(
      (d) => live && setLoaded(d ? { state: "ready", detail: d } : { state: "gone" }),
      () => live && setLoaded({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [id, tick, n]);
  return { loaded, reload: () => setN((x) => x + 1) };
}

function factsOf(d: Detail, now: number): string {
  const when = dateText(d.createdAt, now).replace("Today, ", "today at ").replace("Yesterday, ", "yesterday at ");
  return [at("trs.factImported", { name: d.sourceName ?? at("trs.audioFile") }), when, lengthText(d.durationSec)].join(", ");
}

const unfinishedTitle = (d: Detail): string => {
  if (d.status === "failed") return at("trs.stopped");
  return at(d.status === "transcribing" || d.status === "queued" ? "trs.still" : "trs.notFinished");
};

function Placeholder({ back, children }: { back: ReactNode; children: ReactNode }) {
  return (
    <div className="sk-page tr-page">
      {back}
      {children}
    </div>
  );
}

/** The search inside a transcript: which match is current, and bringing a line into view (showing more lines first when it lies beyond them). */
function useFinder(d: Detail, query: string) {
  const [current, setCurrent] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const root = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => findMatches(d.segments, query), [d.segments, query]);
  useEffect(() => setCurrent(0), [query]);
  const go = (seg: number) => {
    if (seg >= limit) setLimit(Math.ceil((seg + 1) / PAGE) * PAGE);
    requestAnimationFrame(() => root.current?.querySelector(`[data-seg="${seg}"]`)?.scrollIntoView({ block: "center" }));
  };
  const step = (by: number) => {
    const next = (current + by + matches.length) % matches.length;
    setCurrent(next);
    go(matches[next]!.segment);
  };
  return { root, matches, current, limit, setLimit, step };
}

function Words({ detail: d, unfinished, children }: { detail: Detail; unfinished: boolean; children: ReactNode }) {
  if (d.segments.length > 0) return <>{children}</>;
  return (
    <div className="lm-card">
      <EmptyState icon="microphone" title={at(unfinished ? "trs.nothingYet" : "trs.noSpeech")}>
        {at(unfinished ? "trs.appear" : "trs.noSpeechBody")}
      </EmptyState>
    </div>
  );
}

/** What the last copy or export answered. */
function Notices({ saved, title, copied, onSaved, onCopied }: { saved: Saved | null; title: string; copied: boolean; onSaved(): void; onCopied(): void }) {
  return (
    <>
      {saved?.ok === true ? (
        <MeetingToast
          tone="ok"
          icon="circle-check"
          title={at("meet.saved", { folder: saved.folder })}
          body={saved.name}
          onClose={onSaved}
          action={{ label: at("meet.showFolder"), onClick: () => void transcripts.showSaved() }}
        />
      ) : null}
      {saved?.ok === false ? <MeetingToast tone="red" icon="alert-circle" title={at("meet.saveFailed")} body={title} onClose={onSaved} /> : null}
      {copied ? (
        <Banner
          tone="info"
          icon="circle-check"
          action={
            <Button size="sm" variant="ghost" onClick={onCopied}>
              {at("dp.dismiss")}
            </Button>
          }
        >
          {at("trs.copied")}
        </Banner>
      ) : null}
    </>
  );
}

function Ready({ detail: d, props, reload }: { detail: Detail; props: Props; reload(): void }) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const f = useFinder(d, query);
  const [saved, setSaved] = useState<Saved | null>(null);
  const copy = () => void transcripts.copyText(d.id, { from: 0, to: Number.MAX_SAFE_INTEGER }).then((ok) => ok && setCopied(true));
  const save = async (kind: "txt" | "md") => {
    setSaved(null);
    const result = await transcripts.saveTranscript(d.id, kind).catch((): Saved => ({ ok: false, canceled: false }));
    if (result.ok || !result.canceled) setSaved(result);
    f.root.current?.querySelector<HTMLElement>("[data-export]")?.focus();
  };
  const unfinished = d.status !== "done";
  return (
    <div className="sk-page tr-page" ref={f.root}>
      <Back onBack={props.onBack} />
      <Head
        detail={d}
        facts={`${factsOf(d, Date.now())}, ${props.settings?.model.name ?? ""}`}
        onChanged={reload}
        onDelete={() => props.onDelete({ id: d.id, title: d.title })}
        onCopy={copy}
        onExport={(kind) => void save(kind)}
      />
      <Notices saved={saved} title={d.title} copied={copied} onSaved={() => setSaved(null)} onCopied={() => setCopied(false)} />
      {unfinished ? (
        <Banner tone={d.status === "failed" ? "error" : "info"} title={unfinishedTitle(d)}>
          {d.status === "failed" ? (d.failure?.message ?? at("trs.itFailed")) : at("trs.soFar")}
        </Banner>
      ) : null}
      <SummaryCard detail={d} reload={reload} />
      <ChapterList detail={d} onCopied={() => setCopied(true)} />
      <Find query={query} setQuery={setQuery} current={f.current} total={f.matches.length} onStep={f.step} />
      <Words detail={d} unfinished={unfinished}>
        <Lines detail={d} query={query} matches={f.matches} current={f.current} limit={f.limit} setLimit={f.setLimit} />
      </Words>
      <p className="tr-foot">{at("trs.footNote")}</p>
    </div>
  );
}

const Back = ({ onBack }: { onBack(): void }) => (
  <button type="button" className="tr-back" onClick={onBack}>
    <Icon name="arrow-left" size={16} /> {at("x.tabTranscripts")}
  </button>
);

/** One transcript: title (renamable) and delete, the facts about it, search inside it with previous and next, and its lines with their times. */
export function TranscriptView(props: Props) {
  const { loaded, reload } = useDetail(props.id, props.push.tick);
  const back = <Back onBack={props.onBack} />;
  if (loaded.state === "ready") return <Ready detail={loaded.detail} props={props} reload={reload} />;
  if (loaded.state === "error") {
    return (
      <Placeholder back={back}>
        <div className="lm-card">
          <EmptyState icon="alert-triangle" title={at("trs.loadError")} primary={{ label: at("dp.tryAgain"), onClick: reload }} />
        </div>
      </Placeholder>
    );
  }
  if (loaded.state === "gone") {
    return (
      <Placeholder back={back}>
        <div className="lm-card">
          <EmptyState icon="file-text" title={at("trs.goneTitle")} primary={{ label: at("trs.backList"), onClick: props.onBack }}>
            {at("trs.goneBody")}
          </EmptyState>
        </div>
      </Placeholder>
    );
  }
  return (
    <Placeholder back={back}>
      <div aria-busy="true" aria-label={at("trs.loadingOne")}>
        <Skeleton lines={[30, 100, 100, 70]} />
      </div>
    </Placeholder>
  );
}
