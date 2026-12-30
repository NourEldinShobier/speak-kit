import { useCallback, useEffect, useRef, useState } from "react";
import type { Meeting, MeetingHit, MeetingRow } from "../../../shared/meetings/contract";
import { meetings } from "./api";
import { useMeeting } from "./useMeeting";

const SEARCH_DELAY_MS = 120;

/** Runs `load` now, when the recording state changes and whenever main says the library changed. */
function useReload(load: () => void): void {
  const phase = useMeeting().state;
  useEffect(load, [load, phase]);
  useEffect(() => window.speakkitTranscripts?.onPush(load), [load]);
}

/** The past meetings, newest first; null until the first answer. */
export function useMeetingRows(): MeetingRow[] | null {
  const [rows, setRows] = useState<MeetingRow[] | null>(null);
  const load = useCallback(
    () =>
      void meetings()
        .list()
        .then(setRows, () => {}),
    [],
  );
  useReload(load);
  return rows;
}

/** Recordings that did not reach the library; null until the first answer. */
export function useUnfinished() {
  const [list, setList] = useState<Meeting[] | null>(null);
  const asked = useRef(0);
  const shown = useRef(0);
  const reload = useCallback(() => {
    const n = ++asked.current;
    // An older answer can arrive after a newer one: it would show a recording that is in the library by now.
    const show = (found: Meeting[]) => {
      if (n < shown.current) return;
      shown.current = n;
      setList(found);
    };
    void meetings()
      .listUnfinished()
      .then(show, () => {});
  }, []);
  useReload(reload);
  return { list, reload };
}

export interface Found {
  query: string;
  hits: MeetingHit[];
}

/** What a search finds, asked again when the meetings change; null without a query. The old answer stays until the new one is there. */
export function useMeetingSearch(query: string, rows: MeetingRow[] | null): Found | null {
  const [found, setFound] = useState<Found | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => {
      void meetings()
        .search(q)
        .then(
          (hits) => live && setFound({ query: q, hits }),
          () => {},
        );
    }, SEARCH_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, rows]);
  return q ? found : null;
}

/** Whether a question must say that the notes go too. True until main has answered. */
export function useHasNotes(id: string | undefined): boolean {
  const [has, setHas] = useState(true);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void meetings()
      .typedNotes(id)
      .then(
        (text) => live && setHas(!!text.trim()),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [id]);
  return has;
}
