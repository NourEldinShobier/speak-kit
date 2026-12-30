import { useState } from "react";
import { MAX_STYLES, type CustomStyle } from "@speakkit/dictation";
import { Banner, Button, Icon, SettingRow } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { useSpeechModels } from "../engines";
import { StyleDialog, WriterDownload } from "../modes";

function RemoveKey() {
  const { t } = useT();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Button
        onClick={() =>
          void api.voiceChatRemoveKey().then(
            () => setFailed(false),
            () => setFailed(true),
          )
        }
      >
        {t("apps.adv.removeKey")}
      </Button>
      {failed ? <span role="alert">{t("apps.adv.keyFailed")}</span> : null}
    </>
  );
}

function StyleRows({ styles, onEdit }: { styles: CustomStyle[]; onEdit(style: CustomStyle): void }) {
  const { t } = useT();
  return styles.map((c) => (
    <SettingRow
      key={c.id}
      label={t("apps.adv.styles")}
      description={c.line || c.name}
      control={
        <div className="apps-adv__end">
          <span>{c.name}</span>
          <Button onClick={() => onEdit(c)}>{t("apps.adv.edit")}</Button>
        </div>
      }
    />
  ));
}

/** Folded: the person's own styles and a stored OpenAI key. */
export function Advanced({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const { view } = useSpeechModels();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<{ style?: CustomStyle } | null>(null);
  const { styles, rewriteWriter, rewrite } = s.settings;
  const writer = view?.writer;
  return (
    <div className="lm-card">
      <button type="button" className="apps-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("apps.advanced")}
        <span>
          {t("apps.advancedSummary")}
          <Icon name={open ? "chevron-up" : "chevron-down"} size={14} />
        </span>
      </button>
      {open ? (
        <div className="apps-adv">
          {/* While polish is on the download is shown next to its switch. */}
          {rewriteWriter === "local" && writer && !rewrite.enabled ? <WriterDownload w={writer} /> : null}
          <StyleRows styles={styles} onEdit={(c) => setStyle({ style: c })} />
          <SettingRow
            className="lm-row--control"
            label={t("apps.adv.styles")}
            control={
              <Button iconLeft="plus" disabled={styles.length >= MAX_STYLES} onClick={() => setStyle({})}>
                {t("apps.adv.addStyle")}
              </Button>
            }
          />
          {s.rewriteKey && rewriteWriter !== "groq" ? (
            <div className="apps-adv__key">
              <Banner tone="warning" title={t("apps.adv.keyTitle")} action={<RemoveKey />}>
                {t("apps.adv.keyBody")}
              </Banner>
            </div>
          ) : null}
        </div>
      ) : null}
      {style ? <StyleDialog key={style.style?.id ?? "new"} editing={style.style} styles={styles} onClose={() => setStyle(null)} /> : null}
    </div>
  );
}
