import { Button, Icon, IconButton } from "@speakkit/ui";
import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import "./api";
import "./meetings-page.css";

const seenKey = (page: string) => `meetings.movedSeen.${page}`;

const CHECKED = "meetings.movedChecked";
let checking: Promise<void> | null = null;

/** At the first start of this version: someone with no meetings yet never saw them elsewhere, so the line is marked seen. */
export function checkMovedMeetings(): Promise<void> {
  if (localStorage.getItem(CHECKED)) return Promise.resolve();
  checking ??= (window.speakkitMeetings?.list() ?? Promise.reject(new Error("no bridge"))).then(
    (rows) => {
      if (!rows.length) for (const page of ["library", "history"]) localStorage.setItem(seenKey(page), "1");
      localStorage.setItem(CHECKED, "1");
    },
    () => {
      checking = null;
    },
  );
  return checking;
}

/** "Meetings have their own page now." in Library and in History, to people who had meetings. Either button ends it for good on that page. */
export function MovedNotice({ page, onOpen }: { page: "library" | "history"; onOpen(): void }) {
  const { t } = useT();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (localStorage.getItem(seenKey(page))) return;
    let live = true;
    void checkMovedMeetings().then(() => {
      if (localStorage.getItem(seenKey(page))) return;
      return window.speakkitMeetings?.list().then(
        (rows) => live && setShown(rows.length > 0),
        () => {},
      );
    });
    return () => {
      live = false;
    };
  }, [page]);
  if (!shown) return null;
  const end = () => {
    localStorage.setItem(seenKey(page), "1");
    setShown(false);
  };
  return (
    <div className="mtg-moved" role="note">
      <Icon name="users" size={16} />
      <span>{t("meet.moved")}</span>
      <Button size="sm" variant="ghost" className="mtg-moved__open" onClick={() => (end(), onOpen())}>
        {t("meet.open")}
      </Button>
      <IconButton name="x" size={24} variant="ghost" label={t("common.close")} onClick={end} />
    </div>
  );
}
