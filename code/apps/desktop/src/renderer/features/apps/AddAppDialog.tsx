import { useState } from "react";
import { Button, Icon, Modal, Segmented, Select, TextInput } from "@speakkit/ui";
import "../../../shared/i18n/packs/apps";
import { useT } from "../../i18n";
import { DEFAULT_TONE, keyFor, labelOf, SUGGESTED, TONES, type AppKind, type AppTones, type Tone } from "./model";

const OTHER = "__other";

export function ToneSegmented({ value, label, onChange }: { value: Tone; label: string; onChange(tone: Tone): void }) {
  const { t } = useT();
  return <Segmented label={label} value={value} onChange={(v) => onChange(v as Tone)} items={TONES.map((id) => ({ id, label: t(`apps.${id}`) }))} />;
}

/** Add an app (picked or typed) or a site with its tone. */
export function AddAppDialog({ kind: first, tones, onClose, onAdd }: { kind: AppKind; tones: AppTones; onClose(): void; onAdd(key: string, tone: Tone): void }) {
  const { t } = useT();
  const [kind, setKind] = useState<AppKind>(first);
  const [pick, setPick] = useState<string>(SUGGESTED.find((a) => !(a in tones)) ?? OTHER);
  const [typed, setTyped] = useState("");
  const [tone, setTone] = useState<Tone>(DEFAULT_TONE);
  const input = kind === "app" && pick !== OTHER ? pick : typed;
  const result = keyFor(kind, input, tones);
  const error = typed.trim() === "" || result.ok ? undefined : result.error === "exists" ? t("apps.add.exists", { name: labelOf(input.trim().toLowerCase()) }) : result.error === "bad-site" ? t("apps.add.badSite") : undefined;
  const submit = () => {
    if (!result.ok) return;
    onAdd(result.key, tone);
    onClose();
  };
  const options = [...SUGGESTED.filter((a) => !(a in tones)).map((a) => ({ value: a, label: labelOf(a) })), { value: OTHER, label: t("apps.add.other") }];
  return (
    <Modal
      open
      onClose={onClose}
      title={t("apps.add.title")}
      icon={<Icon name="adjustments-horizontal" size={18} />}
      hint={t("apps.add.hint")}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>{t("apps.add.cancel")}</Button>
          <Button variant="primary" iconLeft="plus" disabled={!result.ok} onClick={submit}>
            {t("apps.add.confirm")}
          </Button>
        </>
      }
    >
      <form
        className="apps-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p style={{ margin: 0 }}>{t("apps.add.lead")}</p>
        <Segmented
          label={t("apps.add.kind")}
          value={kind}
          onChange={(v) => {
            setKind(v as AppKind);
            setTyped("");
          }}
          items={[
            { id: "app", label: t("apps.kindApp") },
            { id: "site", label: t("apps.kindSite") },
          ]}
        />
        {kind === "app" ? (
          <div className="apps-form__group">
            <span className="apps-form__label">{t("apps.kindApp")}</span>
            <Select label={t("apps.kindApp")} value={pick} onChange={setPick} options={options} />
          </div>
        ) : null}
        {kind === "site" || pick === OTHER ? (
          <TextInput
            label={kind === "site" ? t("apps.add.siteField") : t("apps.add.program")}
            {...(kind === "app" ? { hint: t("apps.add.programHint") } : {})}
            placeholder={kind === "site" ? t("apps.add.sitePlaceholder") : undefined}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            error={error}
            data-autofocus=""
            autoComplete="off"
            spellCheck={false}
          />
        ) : null}
        <div className="apps-form__group">
          <span className="apps-form__label">{t("apps.add.toneLabel")}</span>
          <ToneSegmented label={t("apps.add.toneLabel")} value={tone} onChange={setTone} />
        </div>
        {kind === "site" ? <p style={{ margin: 0, color: "var(--text-tertiary)" }}>{t("apps.add.siteNote")}</p> : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
