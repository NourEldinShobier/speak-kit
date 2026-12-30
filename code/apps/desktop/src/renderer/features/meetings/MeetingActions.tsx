import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, IconButton } from "@speakkit/ui";
import type { MeetingRowState, ExportKind } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import type { Asking } from "./MeetingViewDialogs";

export interface MeetingActionsProps {
  title: string;
  state: MeetingRowState;
  hasAudio: boolean;
  onCopy(): void;
  onExport(kind: ExportKind): void;
  onSaveAudio(): void;
  onAsk(asking: Asking): void;
}

/** Copy text and Export once there is a text; "..." always, with what fits the state. */
export function MeetingActions({ title, state, hasAudio, onCopy, onExport, onSaveAudio, onAsk }: MeetingActionsProps) {
  const { t } = useT();
  const ready = state === "ready";
  const making = state === "making" || state === "waiting";
  return (
    <>
      {ready ? (
        <>
          <Button iconLeft="copy" onClick={onCopy}>
            {t("meet.copyText")}
          </Button>
          <DropdownMenu trigger={<Button iconLeft="file-text">{t("meet.export")}</Button>}>
            <DropdownMenuItem icon="copy" onSelect={onCopy}>
              {t("meet.copyText")}
            </DropdownMenuItem>
            <DropdownMenuItem icon="file-text" onSelect={() => onExport("txt")}>
              {t("meet.asTxt")}
            </DropdownMenuItem>
            <DropdownMenuItem icon="file-text" onSelect={() => onExport("md")}>
              {t("meet.asMd")}
            </DropdownMenuItem>
          </DropdownMenu>
        </>
      ) : null}
      <DropdownMenu trigger={<IconButton name="dots" variant="secondary" size={36} data-meeting-more label={t("meet.more", { title })} />}>
        <DropdownMenuItem icon="pencil" onSelect={() => onAsk("rename")}>
          {t("meet.rename")}
        </DropdownMenuItem>
        {hasAudio && !making ? (
          <DropdownMenuItem icon="download" onSelect={onSaveAudio}>
            {t("meet.saveAudio")}
          </DropdownMenuItem>
        ) : null}
        {hasAudio && ready ? (
          <DropdownMenuItem icon="volume" onSelect={() => onAsk("audio")}>
            {t("meet.deleteAudio")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem icon="trash" destructive onSelect={() => onAsk("delete")}>
          {t(making ? "meet.cancelDelete" : "meet.delete")}
        </DropdownMenuItem>
      </DropdownMenu>
    </>
  );
}
