import { DropdownMenuItem, DropdownMenuSeparator } from "@speakkit/ui";
import type { MeetingRow, Saved } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { RowMenu, type useRowMenu } from "../row-menu";
import { meetings } from "./api";
import type { Asking } from "./MeetingViewDialogs";

/** What the menu can do with the recording of a meeting that has one. */
function AudioItems({ row, onSave, onDelete }: { row: MeetingRow; onSave(): void; onDelete(): void }) {
  const { t } = useT();
  if (!row.hasAudio || row.state === "making" || row.state === "waiting") return null;
  return (
    <>
      <DropdownMenuItem icon="download" onSelect={onSave}>
        {t("meet.saveAudio")}
      </DropdownMenuItem>
      {row.state === "ready" ? (
        <DropdownMenuItem icon="volume" onSelect={onDelete}>
          {t("meet.deleteAudio")}
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

interface PastItemsProps {
  menu: ReturnType<typeof useRowMenu>;
  row: MeetingRow;
  onOpen(id: string): void;
  setAsking(asking: Asking | "export"): void;
  onCopy(): void;
  report(saved: Saved): void;
  onDelete(): void;
}

export function PastItems({ menu, row, onOpen, setAsking, onCopy, report, onDelete }: PastItemsProps) {
  const { t } = useT();
  const { id, title } = row;
  const ready = row.state === "ready";
  const making = row.state === "making" || row.state === "waiting";
  return (
    <RowMenu menu={menu} label={t("meet.more", { title })}>
      <DropdownMenuItem icon="book-2" onSelect={() => onOpen(id)}>
        {t("meet.open")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="pencil" onSelect={() => setAsking("rename")}>
        {t("meet.rename")}
      </DropdownMenuItem>
      {ready ? (
        <>
          <DropdownMenuItem icon="copy" onSelect={onCopy}>
            {t("meet.copyText")}
          </DropdownMenuItem>
          <DropdownMenuItem icon="file-text" onSelect={() => setAsking("export")}>
            {t("meet.export")}
          </DropdownMenuItem>
        </>
      ) : null}
      <AudioItems row={row} onSave={() => void meetings().saveAudio(id).then(report)} onDelete={() => setAsking("audio")} />
      <DropdownMenuSeparator />
      <DropdownMenuItem icon="trash" destructive onSelect={onDelete}>
        {t(making ? "meet.cancelDelete" : "meet.delete")}
      </DropdownMenuItem>
    </RowMenu>
  );
}
