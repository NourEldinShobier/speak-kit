import { Button, TextInput } from "@speakkit/ui";
import { useState } from "react";
import { useT } from "../../i18n";
import { formatBytes } from "../../ui";
import { meetings } from "./api";
import { Confirm, MeetingDialog } from "./parts";

export type Asking = "rename" | "delete" | "audio" | null;

/** Closing with X or Escape deletes nothing: the question returns next time, and unanswered audio goes after 7 days. */
export function KeepAudioDialog({ id, bytes, onClose }: { id: string; bytes: number; onClose(): void }) {
  const { t } = useT();
  const answer = (keep: boolean) => void meetings().keepAudio(id, keep).then(onClose);
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={t("meet.keepTitle")}
      footer={
        <>
          <Button data-autofocus onClick={() => answer(true)}>
            {t("meet.keep")}
          </Button>
          <Button variant="danger" onClick={() => answer(false)}>
            {t("meet.removeAudio")}
          </Button>
        </>
      }
    >
      <p>{t("meet.keepBody")}</p>
      <p className="meet-hint">{t("meet.keepSize", { size: formatBytes(bytes) })}</p>
    </MeetingDialog>
  );
}

/** The meeting a dialog is about, from a row or from its page. */
export interface Subject {
  id: string;
  title: string;
  hasNotes: boolean;
}

function RenameDialog({ doc, onClose }: { doc: Subject; onClose(): void }) {
  const { t } = useT();
  const [title, setTitle] = useState(doc.title);
  const unchanged = !title.trim() || title.trim() === doc.title;
  const save = () => void meetings().rename(doc.id, title.trim()).then(onClose);
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={t("meet.rename")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={unchanged} onClick={save}>
            {t("meet.save")}
          </Button>
        </>
      }
    >
      <TextInput
        label={t("meet.titleLabel")}
        value={title}
        maxLength={200}
        dir="auto"
        data-autofocus
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !unchanged && save()}
      />
    </MeetingDialog>
  );
}

export function ViewDialogs({ doc, asking, onClose, onDeleted }: { doc: Subject; asking: Asking; onClose(): void; onDeleted(): void }) {
  const { t } = useT();
  if (asking === "rename") return <RenameDialog doc={doc} onClose={onClose} />;
  if (asking === "delete")
    return (
      <Confirm
        title={t("meet.deleteTitle")}
        body={t(doc.hasNotes ? "meet.deleteNotes" : "meet.deleteBody")}
        action={t("meet.delete")}
        onClose={onClose}
        onConfirm={() => void window.speakkitTranscripts.remove(doc.id).then(onDeleted)}
      />
    );
  if (asking === "audio")
    return (
      <Confirm
        title={t("meet.deleteAudio")}
        body={t("meet.keepBody")}
        action={t("meet.removeAudio")}
        onClose={onClose}
        onConfirm={() => void window.speakkitTranscripts.deleteAudio(doc.id).then(onClose)}
      />
    );
  return null;
}
