import type { Term } from "@speakkit/dictation";
import { Button, Icon, IconButton } from "@speakkit/ui";
import { useT } from "../../i18n";

/** Words learned from fixes, waiting for Add or dismiss. */
export function Suggested({ terms, onTake, onDrop }: { terms: Term[]; onTake(id: string): void; onDrop(id: string): void }) {
  const { t } = useT();
  return (
    <section className="lm-section" data-testid="suggested">
      <h3 className="lm-section__title">{t("vp.suggestedTitle")}</h3>
      <ul className="lm-card vocab-list" aria-label={t("vp.suggestedTitle")}>
        {terms.map((x) => (
          <li key={x.id} className="lm-row vocab-row vocab-row--suggest">
            <span className="vocab-row__tile" aria-hidden="true">
              <Icon name="sparkles" size={16} />
            </span>
            <span className="vocab-row__main">
              <span className="vocab-row__word">{x.word}</span>
              <span className="vocab-row__say">{t("vp.changed", { heard: x.learned?.heard ?? x.soundsLike.join(", ") })}</span>
            </span>
            <Button size="sm" onClick={() => onTake(x.id)}>
              {t("vp.take")}
            </Button>
            <IconButton name="x" size={28} label={t("vp.delete", { word: x.word })} onClick={() => onDrop(x.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
