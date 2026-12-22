import { useEffect, useState } from "react";
import { Banner, Button, Modal } from "@speakkit/ui";
import type { StorageItem } from "../../../shared/storage-items";
import { api, cleanError, formatBytes } from "../../ui";
import "../../../shared/i18n/packs/settings";
import { useT, type Translator } from "../../i18n";
import { IconRow } from "./IconRow";

const LOOK = { speech: "microphone", writer: "sparkles", voice: "headphones", exports: "download", ocr: "file-text" } as const;

export function itemName(t: Translator["t"], i: StorageItem): string {
  if (i.kind === "speech") return t("s.free.speech", { name: i.name ?? "" });
  return t(`s.free.${i.kind}`);
}

export function FreeSpaceList({ items, busy, onDelete }: { items: StorageItem[]; busy: string | null; onDelete(id: string): void }) {
  const { t } = useT();
  if (!items.length) return <p className="sk-note">{t("s.free.empty")}</p>;
  return (
    <div className="lm-card" data-testid="free-space-list">
      {items.map((i) => {
        const name = itemName(t, i);
        return (
          <IconRow
            key={i.id}
            icon={LOOK[i.kind]}
            tint="grey"
            label={name}
            description={t(`s.free.state.${i.state}`, { size: formatBytes(i.bytes) })}
            control={
              <Button aria-label={t("s.free.deleteLabel", { name })} disabled={i.state !== "free" || busy !== null} loading={busy === i.id} onClick={() => onDelete(i.id)}>
                {t("s.store.delete")}
              </Button>
            }
          />
        );
      })}
    </div>
  );
}

/** Privacy > Free up space: each model and cache with its size and use; one click deletes one item. */
export function FreeSpaceDialog({ open, onClose, onChanged }: { open: boolean; onClose(): void; onChanged(): void }) {
  const { t } = useT();
  const [items, setItems] = useState<StorageItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setError("");
    api.storageItems().then(setItems, (e) => setError(cleanError(e)));
  }, [open]);
  const remove = (id: string) => {
    setBusy(id);
    setError("");
    api
      .deleteStorageItem(id)
      .then(setItems, (e) => setError(cleanError(e)))
      .finally(() => {
        setBusy(null);
        onChanged();
      });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("s.store.free")}
      sub={t("s.free.sub")}
      width={480}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("s.free.done")}
        </Button>
      }
    >
      {error && <Banner tone="error">{error}</Banner>}
      {items ? <FreeSpaceList items={items} busy={busy} onDelete={remove} /> : <p className="sk-note">{t("s.store.measuring")}</p>}
      <div>
        <Button iconLeft="folder" onClick={() => api.openPath("models")}>
          {t("s.about.openModels")}
        </Button>
      </div>
    </Modal>
  );
}
