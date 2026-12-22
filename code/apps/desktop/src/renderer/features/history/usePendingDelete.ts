import { useEffect, useRef, useState } from "react";

const UNDO_MS = 6000;

/** Delete with Undo: the entry is hidden at once and removed when the toast ends, is closed, or the page is left. */
export function usePendingDelete(remove: (id: string) => Promise<void>) {
  const [gone, setGone] = useState<string | null>(null);
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const run = useRef(remove);
  run.current = remove;
  const commit = () => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    clearTimeout(p.timer);
    void run.current(p.id).finally(() => setGone((g) => (g === p.id ? null : g)));
  };
  const last = useRef(commit);
  last.current = commit;
  useEffect(() => () => last.current(), []);
  return {
    gone,
    commit,
    start(id: string) {
      commit();
      pending.current = { id, timer: setTimeout(() => last.current(), UNDO_MS) };
      setGone(id);
    },
    undo() {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      setGone(null);
    },
  };
}
