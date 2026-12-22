import { useState } from "react";
import { addPronunciation, applyReadAs, MAX_PRONUNCIATIONS, MAX_SPOKEN, MAX_WRITTEN, type Pronunciation } from "@speakkit/dictation";
import { Banner, Button, EmptyState, Icon, IconButton, TextInput } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { patchDictation, useDictation } from "../dictation-bridge";
import { usePlayer } from "../../pages";
import { pronunciationCount } from "./model";
import { useLive } from "./useLive";
import { useT } from "../../i18n";
import "../../../shared/i18n/packs/voices";

const voiceName = (id: string): string => {
  const n = id.replace(/^[a-z]{2}_/, "");
  return n ? n[0]!.toUpperCase() + n.slice(1) : id;
};

const ERRORS = {
  empty: "Type both the written form and how it is said.",
  "too-long": `The written form can be up to ${MAX_WRITTEN} characters and the spoken form up to ${MAX_SPOKEN}.`,
  duplicate: "That written form is already in the list.",
  full: `The list is full: ${MAX_PRONUNCIATIONS} entries.`,
  same: "The spoken form is the same as the written one. Spell it the way it should sound.",
} as const;

/** The word and how to say it, added to the list in place. */
function AddForm({ list, onSave }: { list: readonly Pronunciation[]; onSave(next: Pronunciation[]): void }) {
  const { t } = useT();
  const [written, setWritten] = useState("");
  const [spoken, setSpoken] = useState("");
  const [error, setError] = useState<string | undefined>();
  const submit = () => {
    const r = addPronunciation(list, { written, spoken });
    if (!r.ok) return setError(ERRORS[r.error]);
    onSave(r.list);
    setError(undefined);
    setWritten("");
    setSpoken("");
  };
  return (
    <form
      className="lm-card vocab-add"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="lm-section__title">{t("v.p.title")}</h3>
      <p className="lm-section__desc">{t("v.p.sub")}</p>
      <div className="vocab-add__row">
        <TextInput label={t("v.p.word")} placeholder="GitHub" value={written} onChange={(e) => setWritten(e.target.value)} autoComplete="off" spellCheck={false} />
        <TextInput className="vocab-add__say" label={t("v.p.say")} placeholder="git hub" value={spoken} onChange={(e) => setSpoken(e.target.value)} autoComplete="off" spellCheck={false} />
        <Button type="submit" variant="primary" iconLeft="plus" disabled={!written.trim() || !spoken.trim()}>
          {t("v.p.add")}
        </Button>
      </div>
      {error ? (
        <p className="vocab-add__error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

interface Play {
  playing: string | null;
  toggle(voice: string, text: string, key?: string): Promise<void>;
}

function PronRow({ p, voice, play, onDelete }: { p: Pronunciation; voice: string; play: Play; onDelete(): void }) {
  const on = play.playing === p.id;
  return (
    <li className="lm-row vocab-pron" data-pron={p.id}>
      <span className="vocab-pron__written">{p.written}</span>
      <Icon name="arrow-right" size={16} className="vocab-arrow" />
      <span className="vocab-pron__read">{p.spoken}</span>
      <span className="vocab-row__acts is-visible">
        <IconButton name={on ? "player-pause" : "player-play"} size={28} label={`Play sample of ${p.written}`} aria-pressed={on} onClick={() => void play.toggle(voice, p.spoken, p.id)} />
        <IconButton name="trash" size={28} label={`Delete ${p.written}`} onClick={onDelete} />
      </span>
    </li>
  );
}

interface TableProps {
  list: Pronunciation[];
  voice: string;
  play: Play;
  onDelete(id: string): void;
}

function PronTable({ list, voice, play, onDelete }: TableProps) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? list.filter((p) => p.written.toLowerCase().includes(q) || p.spoken.toLowerCase().includes(q)) : list;
  return (
    <div className="lm-card vocab-card">
      <div className="vocab-bar">
        <TextInput icon="search" aria-label="Search pronunciations" placeholder="Search pronunciations" value={query} onChange={(e) => setQuery(e.target.value)} frameClassName="vocab-bar__search" />
        <span className="vocab-count" data-testid="pron-count">
          {pronunciationCount(list.length, MAX_PRONUNCIATIONS)}
        </span>
      </div>
      <div className="vocab-pron vocab-pron--head" aria-hidden="true">
        <span>Written as</span>
        <span />
        <span>Read as</span>
        <span>Sample voice: {voiceName(voice)}</span>
      </div>
      {shown.length === 0 ? (
        <p className="vocab-empty-line">Nothing matches that search.</p>
      ) : (
        <ul className="vocab-list vocab-list--scroll" aria-label="Pronunciations" tabIndex={0}>
          {shown.map((p) => (
            <PronRow key={p.id} p={p} voice={voice} play={play} onDelete={() => onDelete(p.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** A sentence typed in, how the reader will say it, and a Play button. */
function TryReader({ list, voice, play }: { list: readonly Pronunciation[]; voice: string; play: Play }) {
  const [test, setTest] = useState("The GIF was deployed with kubectl.");
  const spoken = applyReadAs(test, list);
  const on = play.playing === "test";
  return (
    <section className="lm-section" aria-label="Try the reader">
      <header className="lm-section__head">
        <h3 className="lm-section__title">Try the reader</h3>
        <p className="lm-section__desc">Type a sentence to see how it is said, and play it.</p>
      </header>
      <div className="lm-card vocab-tester__card">
        <div className="vocab-tester__in">
          <TextInput aria-label="Sentence to read" value={test} onChange={(e) => setTest(e.target.value)} maxLength={300} autoComplete="off" spellCheck={false} />
        </div>
        <div className="vocab-final">
          <div className="vocab-final__text">
            <span className="vocab-final__label">Spoken wording</span>
            <span data-testid="spoken-wording">{spoken || "Nothing to read"}</span>
          </div>
          <Button iconLeft={on ? "player-pause" : "player-play"} disabled={!spoken.trim()} onClick={() => void play.toggle(voice, spoken, "test")}>
            {on ? "Stop" : "Play"}
          </Button>
        </div>
      </div>
    </section>
  );
}

function PronunciationList({ s, voice }: { s: DictationStatus; voice: string }) {
  const { t } = useT();
  const [list, update] = useLive<Pronunciation>(s.settings.readAs, (next) => patchDictation({ readAs: next }));
  const { playing, error, toggle } = usePlayer();
  const play: Play = { playing, toggle };
  return (
    <>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <AddForm list={list} onSave={(next) => update(() => next)} />
      {list.length === 0 ? (
        <EmptyState icon="adjustments-horizontal" title={t("v.p.empty")}>
          {t("v.p.emptyBody")}
        </EmptyState>
      ) : (
        <>
          <PronTable list={list} voice={voice} play={play} onDelete={(id) => update((cur) => cur.filter((x) => x.id !== id))} />
          <TryReader list={list} voice={voice} play={play} />
        </>
      )}
    </>
  );
}

/** How the reader and voice chat say a written form, shown in the Pronunciations tab of the Voices page. The text on screen does not change. */
export function Pronunciations({ voice }: { voice: string }) {
  const s = useDictation();
  return s ? <PronunciationList s={s} voice={voice} /> : null;
}
