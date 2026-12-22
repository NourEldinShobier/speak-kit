import { useState } from "react";
import { Button, Modal, TextInput } from "@speakkit/ui";
import type { DocMeta } from "../../../shared/library/contract";
import { useT } from "../../i18n";
import { library } from "./api";

export function RenameDialog({ doc, onClose, onDone }: { doc: DocMeta | null; onClose(): void; onDone(): void }) {
  const { t } = useT();
  const [title, setTitle] = useState(doc?.title ?? "");
  return (
    <Modal
      open={!!doc}
      onClose={onClose}
      title={t("lib.renameShort")}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!title.trim() || title.trim() === doc?.title} onClick={() => doc && void library.rename(doc.id, title).then(onDone)}>
            {t("lib.save")}
          </Button>
        </>
      }
    >
      <TextInput label={t("lib.titleLabel")} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus onFocus={(e) => e.currentTarget.select()} />
    </Modal>
  );
}

