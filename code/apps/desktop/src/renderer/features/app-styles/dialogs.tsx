import { useState } from "react";
import { Button, Icon, Modal, Segmented, Select, TextInput } from "@speakkit/ui";
import { useT } from "../../i18n";
import { labelOf, nameFor, SUGGESTED, type AppKind, type AppRow, type AppStyles, type StyleGroups } from "./model";

const OTHER = "__other";

/** Pick one style from the grouped list; nothing changes until Done. */
export function StylePickDialog({ title, value, groups, onClose, onPick }: { title: string; value: string; groups: StyleGroups; onClose(): void; onPick(id: string): void }) {
  const { t } = useT();
  const [picked, setPicked] = useState(value);
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      sub={t("apps.pick.hint")}
      icon={<Icon name="device-desktop" size={18} />}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>{t("apps.add.cancel")}</Button>
          <Button
            variant="primary"
            onClick={() => {
              onPick(picked);
              onClose();
            }}
          >
            {t("apps.pick.done")}
          </Button>
        </>
      }
    >
      <div className="ws-pick" role="radiogroup" aria-label={title}>
        {groups.map((g) => (
          <fieldset key={g.label}>
            <legend>{g.label}</legend>
            {g.items.map((i) => (
              <label key={i.id}>
                <input type="radio" name="ws-style" checked={picked === i.id} onChange={() => setPicked(i.id)} {...(picked === i.id ? { "data-autofocus": "" } : {})} />
                <b>{i.name}</b>
                <span>{i.line}</span>
                {picked === i.id ? <Icon name="check" size={14} /> : null}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </Modal>
  );
}

export function RemoveDialog({ row, onClose, onRemove }: { row: AppRow; onClose(): void; onRemove(): void }) {
  const { t } = useT();
  const name = row.name;
  return (
    <Modal
      open
      onClose={onClose}
      title={t("apps.rm.title", { name })}
      icon={<Icon name="trash" size={18} />}
      iconTone="red"
      hint={t("apps.rm.hint")}
      width={460}
      footer={
        <>
          <Button data-autofocus="" onClick={onClose}>
            {t("apps.rm.keep")}
          </Button>
          <Button variant="danger" iconLeft="trash" onClick={onRemove}>
            {t("apps.rm.confirm")}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{t("apps.rm.body", { name })}</p>
    </Modal>
  );
}

function addError(error: string, input: string, t: ReturnType<typeof useT>["t"]) {
  if (error === "exists") return t("apps.add.exists", { name: labelOf(input.trim().toLowerCase()) });
  return error === "bad-site" ? t("apps.add.badSite") : undefined;
}

function StyleField({ style, setStyle, groups }: { style: string; setStyle(style: string): void; groups: StyleGroups }) {
  const { t } = useT();
  return (
    <div className="apps-form__group">
      <span className="apps-form__label">{t("apps.add.styleLabel")}</span>
      <Select label={t("apps.add.styleLabel")} value={style} onChange={setStyle} options={groups.flatMap((g) => g.items.map((i) => ({ value: i.id, label: i.name })))} />
    </div>
  );
}

interface AddAppFormProps {
  kind: AppKind;
  setKind(kind: AppKind): void;
  pick: string;
  setPick(pick: string): void;
  typed: string;
  setTyped(typed: string): void;
  error: string | undefined;
  style: string;
  setStyle(style: string): void;
  styles: AppStyles;
  groups: StyleGroups;
  submit(): void;
}

function AddAppForm({ kind, setKind, pick, setPick, typed, setTyped, error, style, setStyle, styles, groups, submit }: AddAppFormProps) {
  const { t } = useT();
  const options = [...SUGGESTED.filter((a) => !(a in styles)).map((a) => ({ value: a, label: labelOf(a) })), { value: OTHER, label: t("apps.add.other") }];
  return (
    <form
      className="apps-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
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
      <StyleField style={style} setStyle={setStyle} groups={groups} />
      {kind === "site" ? <p style={{ margin: 0, color: "var(--text-tertiary)" }}>{t("apps.add.siteNote")}</p> : null}
      <button type="submit" hidden />
    </form>
  );
}

/** Add an app (picked or typed) or a site with its writing style. */
export function AddAppDialog({ styles, groups, initial, onClose, onAdd }: { styles: AppStyles; groups: StyleGroups; initial: string; onClose(): void; onAdd(app: string, style: string): void }) {
  const { t } = useT();
  const [kind, setKind] = useState<AppKind>("app");
  const [pick, setPick] = useState<string>(SUGGESTED.find((a) => !(a in styles)) ?? OTHER);
  const [typed, setTyped] = useState("");
  const [style, setStyle] = useState(initial);
  const input = kind === "app" && pick !== OTHER ? pick : typed;
  const result = nameFor(kind, input, styles);
  const error = typed.trim() !== "" && !result.ok ? addError(result.error, input, t) : undefined;
  const submit = () => {
    if (!result.ok) return;
    onAdd(result.id, style);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t("apps.add.title")}
      sub={t("apps.add.lead")}
      icon={<Icon name="adjustments-horizontal" size={18} />}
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
      <AddAppForm
        kind={kind}
        setKind={setKind}
        pick={pick}
        setPick={setPick}
        typed={typed}
        setTyped={setTyped}
        error={error}
        style={style}
        setStyle={setStyle}
        styles={styles}
        groups={groups}
        submit={submit}
      />
    </Modal>
  );
}
