import { useCallback, useEffect, useRef, useState } from "react";
import type { Row } from "@speakkit/transcripts/pure";
import type { Push, SettingsView } from "../../../shared/transcripts/contract";
import { transcripts } from "./api";

/** A counter that moves when anything changes: fetched once, then pushed by the main process. */
export function usePush(): Push {
  const [push, setPush] = useState<Push>({ tick: 0 });
  useEffect(() => {
    let live = true;
    void transcripts.push().then((p) => live && setPush((cur) => (cur.tick >= p.tick && cur.tick > 0 ? cur : p)));
    const off = transcripts.onPush((p) => setPush(p));
    return () => {
      live = false;
      off();
    };
  }, []);
  return push;
}

export interface ListState {
  /** null until the first answer. */
  rows: Row[] | null;
  error: boolean;
  reload(): void;
}

const SEARCH_DELAY_MS = 150;

/** The transcripts for a search, fetched again whenever main says something changed. A failed fetch keeps the old rows and sets `error`. */
export function useTranscriptList(search: string, tick: number): ListState {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [n, setN] = useState(0);
  const latest = useRef(0);
  useEffect(() => {
    const mine = ++latest.current;
    const q = search.trim();
    const run = () =>
      transcripts.list(q ? { search: q } : {}).then(
        (r) => {
          if (mine !== latest.current) return;
          // Meetings have their own page; History lists imported files.
          setRows(r.filter((x) => x.kind !== "meeting"));
          setError(false);
        },
        () => mine === latest.current && setError(true),
      );
    const timer = setTimeout(() => void run(), q ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [search, tick, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { rows, error, reload };
}

/** The settings view (language, notes, model, storage), fetched again when anything changes. */
export function useSettingsView(tick: number): { view: SettingsView | null; set(v: SettingsView): void; failed: boolean } {
  const [view, setView] = useState<SettingsView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    transcripts.settings().then(
      (v) => live && (setView(v), setFailed(false)),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [tick]);
  return { view, set: setView, failed };
}
