import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Banner, Button, EmptyState, Toast, onArrowKeys } from "@speakkit/ui";
import "../../../shared/i18n/packs/dictpages";
import { at } from "../../../shared/i18n";
import { useT, type Translator } from "../../i18n";
import { usePendingDelete } from "./usePendingDelete";
import type { DictationStatus, HistoryItem } from "../../../shared/dictation/contract";
import { DEFAULT_HOTKEY, hotkeyLabels } from "../../../shared/dictation/keys";
import { FixDialog } from "../corrections";
import { HistoryDialogs, type HistoryDialog } from "./HistoryDialogs";
import { Notices } from "./HistoryParts";
import { HistoryRow } from "./HistoryRow";
import { Toolbar } from "./HistoryToolbar";
import { RecordingPanel } from "./RecordingPanel";
import { useDictation } from "../dictation-bridge";
import { dictation, expiryText, focusAfterDelete, groupByDay, historyFooter, patchDictation, platformName, toggled } from "../dictation";
import "../../dictation.css";
import "./history.css";

export { HistoryRow };

function Empty({ s, tryIt }: { s: DictationStatus | null; tryIt: () => void }) {
  const { t } = useT();
  const key = hotkeyLabels(s?.settings.hotkey ?? DEFAULT_HOTKEY, platformName()).join(" + ");
  return (
    <>
      {s?.settings.retention === "off" ? (
        <Banner tone="warning" title={t("hp.offTitle")} action={<Button onClick={() => void patchDictation({ retention: "7d" })}>{t("hp.turnOn")}</Button>}>
          {t("hp.offBody")}
        </Banner>
      ) : null}
      <div className="lm-card">
        <EmptyState icon="history" title={t("hp.emptyTitle")}>
          {t("hp.emptyHint", { key })}
          <div className="dict-keys">
            <Button onClick={tryIt}>{t("hp.tryDictation")}</Button>
          </div>
        </EmptyState>
      </div>
    </>
  );
}

/** Moves focus once the list has reloaded after a delete: to an entry id, or null for the page controls. */
function useFocusAfterReload(items: HistoryItem[]) {
  const focusNext = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const id = focusNext.current;
    if (id === undefined) return;
    focusNext.current = undefined;
    const target = id ? document.querySelector(`[data-row="${CSS.escape(id)}"] button`) : (document.querySelector(".dict-hist__bar input:not(:disabled)") ?? document.querySelector("h1"));
    (target as HTMLElement | null)?.focus();
  }, [items]);
  return focusNext;
}

/** Copies an entry; the row says so for a moment. */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (id: string) => {
    if (!(await dictation.historyCopy(id))) return;
    setCopied(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  };
  return { copied, copy };
}

/** Delete with Undo: the entry hides at once, and focus moves on. */
function useRemoval(items: HistoryItem[], load: () => void, focusNext: ReturnType<typeof useFocusAfterReload>) {
  const doomed = usePendingDelete(async (id) => {
    await dictation.historyRemove(id);
    load();
  });
  // The toast's Undo takes focus; undoing gives it back to the row.
  const removed = useRef<string | null>(null);
  useEffect(() => {
    if (doomed.gone) document.querySelector<HTMLElement>(".hist-toast button")?.focus();
    else if (removed.current)
      [...document.querySelectorAll<HTMLElement>("[data-row]")]
        .find((el) => el.dataset.row === removed.current)
        ?.querySelector("button")
        ?.focus();
    removed.current = doomed.gone;
  }, [doomed.gone]);
  const remove = (id: string) => {
    focusNext.current =
      focusAfterDelete(
        items.map((i) => i.id),
        id,
      ) ?? null;
    doomed.start(id);
  };
  return { doomed, remove };
}

type GroupsProps = {
  items: HistoryItem[];
  load: () => void;
  s: DictationStatus;
  picked: ReadonlySet<string> | null;
  toggle: (id: string) => void;
  openSettings: () => void;
  onFix: (item: HistoryItem) => void;
};

/** Exported for tests. The entries, newest first, in day groups; `copied` is the entry whose text was just copied. */
export function Groups({ items, load, s, picked, toggle, openSettings, onFix }: GroupsProps) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => groupByDay(items, Date.now()), [items]);
  const focusNext = useFocusAfterReload(items);
  const { copied, copy } = useCopy();
  const { t } = useT();
  const { doomed, remove } = useRemoval(items, load, focusNext);
  return (
    <>
      {groups.map((g) => (
        <section key={g.label} className="lm-section" onKeyDown={onArrowKeys("[data-hist-copy]")}>
          <h3 className="lm-section__title">{g.label}</h3>
          <div className="lm-card">
            {g.items
              .filter((item) => item.id !== doomed.gone)
              .map((item) => (
                <Fragment key={item.id}>
                  <HistoryRow
                    item={item}
                    copied={copied === item.id}
                    open={open === item.id}
                    onToggle={() => setOpen((o) => (o === item.id ? null : item.id))}
                    onCopy={() => void copy(item.id)}
                    onFix={() => onFix(item)}
                    onDelete={() => remove(item.id)}
                    // Try again re-runs the last recording only, so only the newest entry can offer it.
                    onRetry={item.outcome === "failed" && item.id === items[0]?.id ? () => void dictation.retry() : undefined}
                    {...(picked && { selection: { checked: picked.has(item.id), toggle: () => toggle(item.id) } })}
                  />
                  {open === item.id && item.recording ? <RecordingPanel item={item} s={s} kept={expiryText(item.expiresInMs, "Kept for")} openDictation={openSettings} /> : null}
                </Fragment>
              ))}
          </div>
        </section>
      ))}
      {doomed.gone && (
        <div className="lm-toast-slot">
          <Toast tone="success" icon="circle-check" title={t("hp.deletedTitle")} action={{ label: t("hp.undo"), onClick: doomed.undo }} onClose={doomed.commit}>
            {t("hp.deletedBody")}
          </Toast>
        </div>
      )}
    </>
  );
}

type T = Translator["t"];

/** "5 dictations, 52 words this week": the line under the History title. */
export function weekLine(items: readonly HistoryItem[], now: number) {
  const week = items.filter((i) => i.at >= now - 7 * 86_400_000 && i.kind !== "interrupted");
  return { n: week.length, words: week.reduce((n, i) => n + i.text.trim().split(/\s+/).filter(Boolean).length, 0) };
}

function Head({ items, t }: { items: HistoryItem[] | null; t: T }) {
  return (
    <div className="sk-page__head">
      <h1>{t("hp.title")}</h1>
      {items && <p>{items.length ? t("hp.summary", weekLine(items, Date.now())) : t("hp.nothing")}</p>}
    </div>
  );
}

/** The entries matching the search, reloaded when the search, the number of entries or the history revision changes. */
function useItems(search: string, total: number, rev: number) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const load = useCallback(() => {
    const id = ++latest.current; // an older, slower answer must not replace a newer one
    dictation.historyList(search.trim() || undefined).then(
      (l) => {
        if (id !== latest.current) return;
        setFailed(false);
        setItems(l);
      },
      () => id === latest.current && setFailed(true),
    );
  }, [search]);
  useEffect(load, [load, total, rev]);
  return { items, setItems, load, failed };
}

/** Which entries are ticked while selecting; null when selection is off. */
function useSelection(items: HistoryItem[] | null) {
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  return {
    picked,
    setPicked,
    setSelecting: (on: boolean) => setPicked(on ? new Set() : null),
    selectAll: () => setPicked(new Set((items ?? []).map((i) => i.id))),
    toggle: (id: string) => setPicked((p) => toggled(p, id)),
  };
}

/** The entries with the notes under them, or the empty state when nothing was dictated yet. */
function Entries(p: {
  s: DictationStatus | null;
  items: HistoryItem[] | null;
  load: () => void;
  sel: ReturnType<typeof useSelection>;
  total: number;
  retention: DictationStatus["settings"]["retention"];
  noMatch: string;
  openSettings: () => void;
  onFix: (item: HistoryItem) => void;
}) {
  if (p.s && p.total === 0) return <Empty s={p.s} tryIt={p.openSettings} />;
  if (!p.s || !p.items)
    return (
      <div className="lm-card hist-skeleton" aria-busy="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="lm-row hist-skeleton__row" />
        ))}
      </div>
    );
  return (
    <>
      <Groups items={p.items} load={p.load} s={p.s} picked={p.sel.picked} toggle={p.sel.toggle} openSettings={p.openSettings} onFix={p.onFix} />
      {p.items.length === 0 && <p className="dict-hist__none">{p.noMatch}</p>}
      <p className="dict-hist__foot">{historyFooter(p.items.length, p.total, p.retention)}</p>
    </>
  );
}

/** The sentence under the History title for the dictation tab: this week's dictations and words. */
export async function historyLeadNow(): Promise<string> {
  const items = await dictation.historyList(undefined);
  if (!items.length) return at("hp.nothing");
  return at("x.histWeek", weekLine(items, Date.now()));
}

/** The numbers the page reads from the status: how many entries, which retention, whether recordings are kept, and the revision that reloads the list. */
function useHistoryNumbers(s: DictationStatus | null) {
  return {
    total: s?.historyCount ?? 0,
    rev: s?.historyRev ?? 0,
    retention: s?.settings.retention ?? "7d",
    keepRecordings: s?.settings.keepRecordings ?? false,
    audioCapMb: s?.settings.audioCapMb ?? 512,
  };
}

/**
 * History > Dictations: what was dictated, searchable, copy, delete, bulk delete, retention and kept recordings. `embedded` leaves out the back link and the title: History puts the page under its own tabs.
 */
export function DictationHistoryPage({ back, embedded, openSettings }: { back?: () => void; embedded?: boolean; openSettings?: () => void }) {
  const s = useDictation();
  const { t } = useT();
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<HistoryDialog>(null);
  const [fixing, setFixing] = useState<HistoryItem | null>(null);
  const { total, rev, retention, keepRecordings, audioCapMb } = useHistoryNumbers(s);
  const { items, setItems, load, failed } = useItems(search, total, rev);
  const sel = useSelection(items);
  const changed = (cleared: boolean) => {
    if (cleared) return setItems([]);
    sel.setPicked(new Set());
    load();
  };
  return (
    <div className={embedded ? "dict-hist dict-hist--embedded" : "sk-page dict-hist"}>
      {embedded ? null : <Head items={items} t={t} />}
      {s ? <Notices s={s} /> : null}
      <Toolbar
        search={search}
        setSearch={setSearch}
        empty={total === 0 || (!items && !failed)}
        none={!!s && total === 0}
        loading={!failed && (!s || !items)}
        retention={retention}
        keepRecordings={keepRecordings}
        onClear={() => setDialog("clear")}
        onRecordings={() => setDialog("recordings")}
        picked={sel.picked}
        shown={items?.length ?? 0}
        setSelecting={sel.setSelecting}
        selectAll={sel.selectAll}
        onDeleteSelected={() => setDialog("delete")}
      />
      {failed ? (
        <div className="lm-card hist-error" role="alert">
          <EmptyState icon="alert-circle" title={t("hp.errorTitle")}>
            <div className="dict-keys">
              <Button onClick={load}>{t("dp.tryAgain")}</Button>
            </div>
          </EmptyState>
        </div>
      ) : (
        <Entries s={s} items={items} load={load} sel={sel} total={total} retention={retention} noMatch={t("hp.noMatch")} openSettings={openSettings ?? back ?? (() => undefined)} onFix={setFixing} />
      )}
      <FixDialog item={fixing} onClose={() => setFixing(null)} />
      <HistoryDialogs dialog={dialog} close={() => setDialog(null)} total={total} picked={sel.picked} keepRecordings={keepRecordings} audioCapMb={audioCapMb} onChanged={changed} />
    </div>
  );
}
