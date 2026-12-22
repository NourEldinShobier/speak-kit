import type { Row } from "@speakkit/transcripts";
import { useCallback, useEffect, useState } from "react";

/** The meetings of the transcripts library, fetched again whenever main says something changed. */
export function useMeetingList(): Row[] {
  const [rows, setRows] = useState<Row[]>([]);
  const load = useCallback(() => void window.speakkitTranscripts?.list({}).then((all) => setRows(all.filter((r) => r.kind === "meeting")), () => {}), []);
  useEffect(() => {
    load();
    return window.speakkitTranscripts?.onPush(load);
  }, [load]);
  return rows;
}
