import { Button, ProgressBar } from "@speakkit/ui";
import type { MeetingRow } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";

/** The line under the title of a past meeting: what is happening with its text, or how it starts. */
export function useStateText(row: MeetingRow): { long: string; short: string } {
  const { t } = useT();
  const one = (s: string) => ({ long: s, short: s });
  if (row.state === "waiting") return one(t("meet.waiting"));
  if (row.state === "making") return one(t("meet.making"));
  if (row.state === "failed") return { long: t("meet.failed"), short: t("meet.failedShort") };
  if (!row.preview) return one(t("meet.noWords"));
  return one(row.preview.from === "notes" ? row.preview.text : t("meet.quote", { text: row.preview.text }));
}

export function Progress({ row }: { row: MeetingRow }) {
  const { t } = useT();
  const percent = Math.floor(100 * row.progress);
  return (
    <span className="mtg-row__progress">
      <ProgressBar value={percent} label={t("meet.making")} />
      <span dir="ltr">{percent}%</span>
    </span>
  );
}

export const Retry = ({ id }: { id: string }) => {
  const { t } = useT();
  return (
    <Button size="sm" iconLeft="refresh" onClick={() => void window.speakkitTranscripts.resume(id)}>
      {t("meet.retry")}
    </Button>
  );
};
