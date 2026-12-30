import { useEffect, useMemo, useState } from "react";
import { MAX_SOUNDS } from "@speakkit/dictation";
import { Icon, Banner, Button, IconButton, Modal, Select } from "@speakkit/ui";
import type { HistoryItem } from "../../../shared/dictation/contract";
import "../../../shared/i18n/packs/dictpages";
import { useT, type Translator } from "../../i18n";
import { patchDictation, useDictation } from "../dictation-bridge";
import { LANGUAGE_OPTIONS } from "../dictation";
import { fixLabel, keepsAll, saveFixes, suggestionsFor } from "./model";
import "./corrections.css";

/** One line per fix found in the edit, each with a button that leaves it out. */
function Found({ labels, remove, t }: { labels: readonly string[]; remove: (label: string) => void; t: Translator }) {
  if (labels.length === 0) return <p className="corr-fix__hint">{t.t("fx.none")}</p>;
  return (
    <ul className="corr-fix__list" aria-label={t.t("fx.found")}>
      {labels.map((label) => (
        <li key={label}>
          <span>{label}</span>
          <IconButton name="x" label={t.t("fx.remove", { fix: label })} size={28} onClick={() => remove(label)} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Fix a dictation: the person corrects the text, Speak Kit shows the misheard words it can see, one line each, and Save keeps them as words that apply from the next dictation on.
 * The text is compared here and never leaves the page; only the saved words go to the settings.
 */
export function FixDialog({ item, onClose }: { item: HistoryItem | null; onClose: () => void }) {
  const s = useDictation();
  const t = useT();
  const [edited, setEdited] = useState("");
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [full, setFull] = useState(false);
  /** After Save: what was learned, and the list as it was, so Undo can put it back. */
  const [learned, setLearned] = useState<{ labels: string[]; before: typeof s extends infer S ? (S extends { settings: { terms: infer T } } ? T : never) : never } | null>(null);
  useEffect(() => {
    if (!item) return;
    setEdited(item.text.trim());
    setRemoved(new Set());
    setFull(false);
    setLearned(null);
  }, [item]);
  const found = useMemo(() => (item ? suggestionsFor(item.text.trim(), edited.trim()) : []), [item, edited]);
  const chosen = found.filter((f) => !removed.has(fixLabel(f)));
  const save = async () => {
    if (!item || !s || chosen.length === 0) return;
    const terms = saveFixes(s.settings.terms, chosen, { now: Date.now(), source: item.id, app: item.app });
    const kept = keepsAll(terms, chosen);
    setFull(!kept);
    if (!kept) return;
    await patchDictation({ terms });
    setLearned({ labels: chosen.map(fixLabel), before: s.settings.terms });
  };
  const undo = async () => {
    if (!learned) return;
    await patchDictation({ terms: learned.before });
    onClose();
  };
  return (
    <Modal
      open={item !== null}
      onClose={onClose}
      title={t.t("fx.title")}
      sub={learned ? undefined : t.t("fx.lead")}
      icon={<Icon name="pencil" size={18} />}
      width={520}
      footer={
        learned ? (
          <>
            <Button onClick={() => void undo()}>{t.t("fx.undo")}</Button>
            <Button variant="primary" onClick={onClose}>
              {t.t("vp.done")}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>{t.t("vp.cancel")}</Button>
            <Button variant="primary" disabled={chosen.length === 0} onClick={() => void save()}>
              {t.t("fx.save")}
            </Button>
          </>
        )
      }
    >
      {learned ? (
        <div className="corr-fix">
          <p className="corr-fix__learned" role="status">
            {t.t("fx.learned", { fix: learned.labels.join(", ") })}
          </p>
        </div>
      ) : (
        <div className="corr-fix">
          <div className="corr-fix__label">
            {t.t("fx.heard")}
            <p className="corr-fix__heard">{item?.text.trim()}</p>
          </div>
          <label className="corr-fix__label">
            {t.t("fx.read")}
            <textarea className="sk-area" aria-label="Corrected text" value={edited} onChange={(e) => setEdited(e.target.value)} rows={3} data-autofocus />
          </label>
          {chosen.length > 0 ? <p className="corr-fix__hint">{t.t("fx.saves", { fix: chosen.map(fixLabel).join(", ") })}</p> : null}
          <Found labels={chosen.map(fixLabel)} remove={(label) => setRemoved((r) => new Set([...r, label]))} t={t} />
          <details className="corr-fix__more">
            <summary>{t.t("fx.more")}</summary>
            {s ? (
              <div className="corr-fix__options">
                <Select
                  label={t.t("fx.model")}
                  value={s.models.find((m) => m.selected)?.id ?? ""}
                  onChange={(model) => void patchDictation({ model: model as typeof s.settings.model })}
                  options={s.models.filter((m) => m.installed).map((m) => ({ value: m.id, label: m.tag }))}
                />
                <Select
                  label={t.t("fx.lang")}
                  value={s.settings.language}
                  onChange={(language) => void patchDictation({ language: language as typeof s.settings.language })}
                  options={LANGUAGE_OPTIONS}
                />
                <p className="corr-fix__hint">{t.t("fx.modelNote")}</p>
              </div>
            ) : null}
          </details>
          {full ? (
            <Banner tone="warning" role="alert">
              {`Nothing was saved: the list of words is full, or a word already has ${MAX_SOUNDS} heard-as spellings. Remove some first.`}
            </Banner>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
