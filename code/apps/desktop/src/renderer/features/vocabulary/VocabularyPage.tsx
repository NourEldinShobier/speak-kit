import { useRef, useState } from "react";
import { acceptSuggestions, exportVocabulary, importVocabulary, MAX_TERMS, removeTerm, type ExportFormat, type Term } from "@speakkit/dictation";
import { Banner, Button, DropdownMenu, DropdownMenuItem, EmptyState, Icon, IconButton, Modal } from "@speakkit/ui";
import "../../../shared/i18n/packs/dictpages";
import { useT, type Translator } from "../../i18n";
import { Page } from "../../ui";
import { dictation, patchDictation, useDictation } from "../dictation-bridge";
import { StatCards } from "../stats";
import { importView, savedTerms, suggestedTerms, type ImportView } from "./model";
import { useLive } from "./useLive";
import { WordDialog } from "./WordDialog";
import "./vocabulary.css";

type T = Translator["t"];
type WordDialogState = { term?: Term } | null;
const NO_TERMS: Term[] = [];

function ResultDialog({ view, onClose, t }: { view: ImportView | null; onClose(): void; t: T }) {
  return (
    <Modal
      open={view !== null}
      onClose={onClose}
      title={view?.title ?? ""}
      width={480}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("vp.done")}
        </Button>
      }
    >
      {view ? (
        <div className="vocab-result">
          {view.body.map((line) => (
            <p key={line} className="sk-modal-text" style={{ margin: 0 }}>
              {line}
            </p>
          ))}
          {view.skipped.length ? (
            <ul className="vocab-result__list" aria-label={t("vp.skipped")}>
              {view.skipped.slice(0, 50).map((x, i) => (
                <li key={`${i}-${x.line}`}>
                  <span>{x.line.length > 60 ? `${x.line.slice(0, 59)}…` : x.line}</span>
                  <em>{x.why}</em>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

function Row({ term, t, onEdit, onDelete }: { term: Term; t: T; onEdit(): void; onDelete(): void }) {
  return (
    <li className="lm-row vocab-row" data-term={term.id}>
      <button type="button" className="vocab-row__main" aria-label={t("vp.edit", { word: term.word })} onClick={onEdit}>
        <span className="vocab-row__word">{term.word}</span>
        <span className="vocab-row__say">{t("vp.say", { say: term.soundsLike.join(", ") || term.word.toLowerCase() })}</span>
      </button>
      <span className={`vocab-badge${term.learned ? " vocab-badge--learned" : ""}`}>{term.learned ? t("vp.learned") : t("vp.added")}</span>
      <IconButton name="trash" label={t("vp.delete", { word: term.word })} size={28} onClick={onDelete} />
    </li>
  );
}

/** The words, the suggested fixes waiting for you, and the dialogs to add or delete. */
function Words({ terms, update, dialog, setDialog, t, onImport, onError }: { onError(message: string): void; terms: Term[]; update(change: (current: Term[]) => Term[]): void; dialog: WordDialogState; setDialog(next: WordDialogState): void; t: T; onImport(): void }) {
  const [query, setQuery] = useState("");
  // While the dialog closes it keeps the title and fields of the last open state, so it does not flash back to "Add".
  const shown = useRef(dialog);
  if (dialog) shown.current = dialog;
  const [deleting, setDeleting] = useState<Term | null>(null);
  const saved = savedTerms(terms);
  const suggested = suggestedTerms(terms);
  const learned = saved.filter((x) => x.learned).length;
  return (
    <>
      {saved.length === 0 && suggested.length === 0 ? (
        <div className="lm-card vocab-empty">
          <EmptyState icon="sparkles" title={t("vp.emptyTitle")}>
            {t("vp.emptyHint")}
            <div className="vocab-empty-acts">
              <Button onClick={onImport}>{t("vp.importList")}</Button>
              <Button variant="primary" iconLeft="plus" onClick={() => setDialog({})}>
                {t("vp.add")}
              </Button>
            </div>
          </EmptyState>
        </div>
      ) : (
      <>
      <StatCards
        stats={[
          { label: t("vp.statWords"), value: String(saved.length), note: t("vp.ofMax", { max: MAX_TERMS }), icon: "sparkles", tone: "blue", good: true },
          { label: t("vp.statLearned"), value: String(learned), note: t("vp.fromHistory"), icon: "history", tone: "purple" },
          { label: t("vp.statSuggested"), value: String(suggested.length), note: t("vp.waiting"), icon: "message", tone: "green", accent: true },
        ]}
      />
      {suggested.length > 0 && (
        <section className="lm-section" data-testid="suggested">
          <header className="lm-section__head">
            <h3 className="lm-section__title">{t("vp.suggestedTitle")}</h3>
            <p className="lm-section__desc">{t("vp.suggestedLead")}</p>
          </header>
          <ul className="vocab-strip" aria-label={t("vp.suggestedTitle")}>
            {suggested.map((x) => (
              <li key={x.id} className="vocab-chip">
                <span className="vocab-chip__heard">{x.learned?.heard ?? x.soundsLike.join(", ")}</span>
                <Icon name="arrow-right" size={16} />
                <b>{x.word}</b>
                <Button size="sm" variant="primary" onClick={() => update((list) => acceptSuggestions(list, [x.id]))}>
                  {t("vp.take")}
                </Button>
                <IconButton name="x" label={t("vp.delete", { word: x.word })} size={24} onClick={() => update((list) => removeTerm(list, x.id))} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="lm-section">
        <header className="lm-section__head">
          <h3 className="lm-section__title">{t("vp.yourWords")}</h3>
        </header>
        <SearchRow terms={terms} t={t} query={query} onQuery={setQuery} onImport={onImport} onError={onError} />
        {saved.length === 0 ? (
          <div className="lm-card">
            <EmptyState icon="book-2" title={t("vp.emptyTitle")}>
              {t("vp.emptyHint")}
              <div className="vocab-empty-acts">
                <Button variant="primary" iconLeft="plus" onClick={() => setDialog({})}>
                  {t("vp.add")}
                </Button>
                <Button iconLeft="upload" onClick={onImport}>
                  {t("vp.import")}
                </Button>
              </div>
            </EmptyState>
          </div>
        ) : (
          <ul className="lm-card vocab-list" aria-label={t("vp.yourWords")}>
            {saved
              .filter((x) => x.word.toLowerCase().includes(query.trim().toLowerCase()))
              .map((x) => (
              <Row key={x.id} term={x} t={t} onEdit={() => setDialog({ term: x })} onDelete={() => setDeleting(x)} />
            ))}
          </ul>
        )}
      </section>
      </>
      )}
      <WordDialog open={dialog !== null} onClose={() => setDialog(null)} terms={terms} editing={shown.current?.term} title={shown.current?.term ? undefined : t("vp.add")} onSave={(next) => update(() => next)} />
      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t("vp.deleteTitle")} icon={<Icon name="trash" size={18} />} iconTone="red"
        width={400}
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>{t("vp.cancel")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (deleting) update((list) => removeTerm(list, deleting.id));
                setDeleting(null);
              }}
            >
              {t("vp.deleteConfirm")}
            </Button>
          </>
        }
      >
        <p className="sk-modal-text">{t("vp.deleteBody", { word: deleting?.word ?? "" })}</p>
      </Modal>
    </>
  );
}

function Transfer({ onAdd, t }: { t: T; onAdd(): void }) {
  return (
    <Button variant="primary" iconLeft="plus" onClick={onAdd}>
      {t("vp.add")}
    </Button>
  );
}

function SearchRow({ terms, t, query, onQuery, onImport, onError }: { terms: Term[]; t: T; query: string; onQuery(next: string): void; onImport(): void; onError(message: string): void }) {
  const save = async (format: ExportFormat) => {
    try {
      await dictation.vocabExport(format, exportVocabulary({ terms }, format));
    } catch {
      onError(t("vp.saveError"));
    }
  };
  return (
    <div className="vocab-transfer">
      <input className="vocab-search" type="search" value={query} placeholder={t("vp.search")} aria-label={t("vp.search")} onChange={(e) => onQuery(e.target.value)} />
      <Button iconLeft="upload" onClick={onImport}>
        {t("vp.import")}
      </Button>
      <DropdownMenu trigger={<Button iconLeft="download">{t("vp.export")}</Button>}>
        <DropdownMenuItem onSelect={() => void save("json")}>{t("vp.expJson")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void save("txt")}>{t("vp.expTxt")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void save("csv")}>{t("vp.expCsv")}</DropdownMenuItem>
      </DropdownMenu>
    </div>
  );
}

/** Vocabulary: the words dictation spells your way, with the fixes it suggests. */
export function VocabularyPage() {
  const s = useDictation();
  const { t } = useT();
  const [result, setResult] = useState<ImportView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<WordDialogState>(null);
  const [terms, update] = useLive(s?.settings.terms ?? NO_TERMS, (next) => patchDictation({ terms: next }));
  // The file dialog is awaited: read the list as it is when the file arrives, so a pending add or edit is kept.
  const live = useRef(terms);
  live.current = terms;
  if (!s)
    return (
      <Page title={t("vp.title")} lead={t("vp.lead")}>
        {null}
      </Page>
    );
  const importFile = async () => {
    setError(null);
    try {
      const file = await dictation.vocabImport();
      if (!file) return;
      const res = importVocabulary({ terms: live.current }, file.text, file.format);
      if (!res.error && res.added) update(() => res.vocabulary.terms);
      setResult(importView(res, file.name, t));
    } catch {
      setError(t("vp.readError"));
    }
  };
  return (
    <Page title={t("vp.title")} lead={t("vp.lead")} action={terms.length ? <Transfer t={t} onAdd={() => setDialog({})} /> : undefined}>
      {error ? (
        <Banner tone="error" title={t("vp.failed")}>
          {error}
        </Banner>
      ) : null}
      <Words onError={setError} terms={terms} update={update} dialog={dialog} setDialog={setDialog} t={t} onImport={() => void importFile()} />
      <ResultDialog view={result} onClose={() => setResult(null)} t={t} />
    </Page>
  );
}
