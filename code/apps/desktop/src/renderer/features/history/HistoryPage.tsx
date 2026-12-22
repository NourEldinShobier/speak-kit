import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Banner, Button, EmptyState, Kbd, Modal, Select, onArrowKeys } from "@speakkit/ui";
import "../../../shared/i18n/packs/dictpages";
import { useT, type Translator } from "../../i18n";
import { StatCards } from "../stats";
import type { DictationStatus, HistoryItem } from "../../../shared/dictation/contract";
import { DEFAULT_HOTKEY, hotkeyLabels } from "../../../shared/dictation/keys";
import { FixDialog } from "../corrections";
import { HistoryDialogs, type HistoryDialog } from "./HistoryDialogs";
import { Notices } from "./HistoryParts";
import { HistoryRow } from "./HistoryRow";
import { Toolbar } from "./HistoryToolbar";
import { RecordingPanel } from "./RecordingPanel";
import { useDictation } from "../dictation-bridge";
import "../dictation/dictation.css";
import "./history.css";
import { RETENTION_OPTIONS, dictation, expiryText, focusAfterDelete, groupByDay, historyFooter, historyLead, patchDictation, platformName, toggled } from "../dictation";

export { HistoryRow };

function Empty({ s }: { s: DictationStatus | null }) {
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
          <Kbd>{key}</Kbd>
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
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => groupByDay(items, Date.now()), [items]);
  const focusNext = useFocusAfterReload(items);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (id: string) => {
    if (!(await dictation.historyCopy(id))) return;
    setCopied(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  };
  const [doomed, setDoomed] = useState<string | null>(null);
  const { t } = useT();
  const remove = async (id: string) => {
    focusNext.current =
      focusAfterDelete(
        items.map((i) => i.id),
        id,
      ) ?? null;
    await dictation.historyRemove(id);
    load();
  };
  return (
    <>
      {groups.map((g) => (
    <section key={g.label} className="lm-section" onKeyDown={onArrowKeys("[data-hist-copy]")}>
      <h3 className="lm-section__title">{g.label}</h3>
      <div className="lm-card">
        {g.items.map((item) => (
          <Fragment key={item.id}>
            <HistoryRow
              item={item}
              copied={copied === item.id}
              open={open === item.id}
              onToggle={() => setOpen((o) => (o === item.id ? null : item.id))}
              onCopy={() => void copy(item.id)}
              onFix={() => onFix(item)}
              onDelete={() => setDoomed(item.id)}
              onPaste={() => void dictation.pasteLast(item.id)}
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
      <Modal
        open={doomed !== null}
        onClose={() => setDoomed(null)}
        title={t("hp.deleteTitle")}
        width={400}
        footer={
          <>
            <Button onClick={() => setDoomed(null)} data-autofocus>
              {t("hp.cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (doomed) void remove(doomed);
                setDoomed(null);
              }}
            >
              {t("hp.delete")}
            </Button>
          </>
        }
      >
        <p className="sk-modal-text">{t("hp.deleteBody")}</p>
      </Modal>
    </>
  );
}

type T = Translator["t"];

function weekStats(items: readonly HistoryItem[], now: number) {
  const day = 86_400_000;
  const inRange = (from: number, to: number) => items.filter((i) => i.at >= from && i.at < to && i.kind !== "interrupted");
  const week = inRange(now - 7 * day, now + day);
  const before = inRange(now - 14 * day, now - 7 * day);
  const words = week.reduce((n, i) => n + i.text.trim().split(/\s+/).filter(Boolean).length, 0);
  const fixes = items.reduce((n, i) => n + (i.corrected?.length ?? 0), 0);
  return { count: week.length, diff: before.length ? week.length - before.length : null, words, avg: week.length ? Math.round(words / week.length) : 0, fixes };
}

function KeepFor({ retention, t }: { retention: DictationStatus["settings"]["retention"]; t: T }) {
  return (
    <label className="hist-keep">
      {t("hp.keepFor")}
      <Select label={t("hp.keepFor")} value={retention} onChange={(r) => void patchDictation({ retention: r as typeof retention })} options={RETENTION_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
    </label>
  );
}

/** The Keep for select, for the History frame's header (right side) when the page is embedded. */
export function KeepForHeader() {
  const s = useDictation();
  const { t } = useT();
  return <KeepFor retention={s?.settings.retention ?? "7d"} t={t} />;
}

function Head({ retention, items, t, embedded }: { retention: DictationStatus["settings"]["retention"]; items: HistoryItem[]; t: T; embedded: boolean | undefined }) {
  const n = weekStats(items, Date.now());
  return (
    <>
      {embedded ? null : (
        <div className="hist-head">
          <div className="sk-page__head">
            <h1>{t("hp.title")}</h1>
            <p>{t("hp.lead")}</p>
          </div>
          <KeepFor retention={retention} t={t} />
        </div>
      )}
      <StatCards
        stats={[
          { label: t("hp.statWeek"), value: String(n.count), note: n.diff === null ? t("hp.thisWeek") : t("hp.vsLast", { n: `${n.diff >= 0 ? "+" : ""}${n.diff}` }), icon: "history", tone: "blue", good: n.diff !== null && n.diff >= 0 },
          { label: t("hp.statWords"), value: n.words.toLocaleString(), note: t("hp.avg", { n: n.avg }), icon: "keyboard", tone: "green", good: true },
          { label: t("hp.statFixes"), value: String(n.fixes), note: t("hp.toVocab"), icon: "sparkles", tone: "purple" },
        ]}
      />
    </>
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
  if (p.total === 0) return <Empty s={p.s} />;
  if (!p.s) return null;
  return (
    <>
      <Groups items={p.items ?? []} load={p.load} s={p.s} picked={p.sel.picked} toggle={p.sel.toggle} openSettings={p.openSettings} onFix={p.onFix} />
      {p.items?.length === 0 && <p className="dict-hist__none">{p.noMatch}</p>}
      <p className="dict-hist__foot">{historyFooter(p.items?.length ?? 0, p.total, p.retention)}</p>
    </>
  );
}

/** The sentence under the History title for the dictation tab (how long entries are kept). */
export async function historyLeadNow(): Promise<string> {
  return historyLead((await dictation.status()).settings.retention);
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
      <Head retention={retention} items={items ?? []} t={t} embedded={embedded} />
      {s ? <Notices s={s} /> : null}
      <Toolbar
        search={search}
        setSearch={setSearch}
        empty={total === 0}
        keepRecordings={keepRecordings}
        onClear={() => setDialog("clear")}
        onRecordings={() => setDialog("recordings")}
        picked={sel.picked}
        shown={items?.length ?? 0}
        setSelecting={sel.setSelecting}
        selectAll={sel.selectAll}
        onDeleteSelected={() => setDialog("delete")}
      />
      {failed && (
        <p className="dict-hist__none" role="alert">
          {t("hp.loadFailed")}
        </p>
      )}
      <Entries s={s} items={items} load={load} sel={sel} total={total} retention={retention} noMatch={t("hp.noMatch")} openSettings={openSettings ?? back ?? (() => undefined)} onFix={setFixing} />
      <FixDialog item={fixing} onClose={() => setFixing(null)} />
      <HistoryDialogs dialog={dialog} close={() => setDialog(null)} total={total} picked={sel.picked} keepRecordings={keepRecordings} audioCapMb={audioCapMb} onChanged={changed} />
    </div>
  );
}
