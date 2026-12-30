import { Button } from "@speakkit/ui";
import type { Erased, ExportKind, Saved } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { MeetingDialog, MeetingToast } from "./parts";

/** What a row's menu did: text copied, or a file saved or not. Or that a recording is not deleted, or not all of it. */
export type Feedback = { title: string } & ({ kind: "copied" } | { kind: "saved"; saved: Saved } | { kind: "deleted"; erased: Exclude<Erased, "yes"> });

export function FeedbackToast({ note, onClose }: { note: Feedback; onClose(): void }) {
  const { t } = useT();
  if (note.kind === "deleted") {
    const kept = note.erased === "no";
    return (
      <MeetingToast
        tone={kept ? "red" : "orange"}
        icon={kept ? "alert-circle" : "info-circle"}
        title={t(kept ? "meet.eraseFailed" : "meet.eraseLater")}
        body={t(kept ? "meet.eraseFailedBody" : "meet.eraseLaterBody", { title: note.title })}
        onClose={onClose}
      />
    );
  }
  if (note.kind === "copied") return <MeetingToast tone="ok" icon="circle-check" title={t("meet.textCopied")} body={note.title} onClose={onClose} />;
  if (!note.saved.ok) return <MeetingToast tone="red" icon="alert-circle" title={t("meet.saveFailed")} body={note.title} onClose={onClose} />;
  return (
    <MeetingToast
      tone="ok"
      icon="circle-check"
      title={t("meet.saved", { folder: note.saved.folder })}
      body={note.saved.name}
      onClose={onClose}
      action={{ label: t("meet.showFolder"), onClick: () => void meetings().showSaved() }}
    />
  );
}

/** Which kind of file "Export" in a row's menu should write. */
export function ExportKindDialog({ onClose, onPick }: { onClose(): void; onPick(kind: ExportKind): void }) {
  const { t } = useT();
  return (
    <MeetingDialog open onClose={onClose} title={t("meet.export")} footer={<Button onClick={onClose}>{t("common.cancel")}</Button>}>
      <Button data-autofocus iconLeft="file-text" className="meet-wide" onClick={() => onPick("txt")}>
        {t("meet.asTxt")}
      </Button>
      <Button iconLeft="file-text" className="meet-wide" onClick={() => onPick("md")}>
        {t("meet.asMd")}
      </Button>
    </MeetingDialog>
  );
}
