import { useEffect, useRef, useState } from "react";
import { MAX_STYLES, type CustomStyle } from "@speakkit/dictation";
import { Banner, Button, Icon, IconButton, Modal, Select, SettingRow, Toggle } from "@speakkit/ui";
import "../../../shared/i18n/packs/apps";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { api, Page } from "../../ui";
import { dictation, patchDictation, useDictation } from "../dictation-bridge";
import { useSpeechModels } from "../engines";
import { StyleDialog, WriterDownload } from "../modes";
import { AddAppDialog, ToneSegmented } from "./AddAppDialog";
import { rowsOf, seenOf, withTone, without, type AppKind, type AppRow, type AppTones, type Hidden, type Seen, type Tone } from "./model";
import "./apps.css";

const save = (appTones: Record<string, "casual" | "neutral" | "formal">) => void patchDictation({ appTones });

function RemoveDialog({ row, onClose, onRemove }: { row: AppRow; onClose(): void; onRemove(): void }) {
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
          <Button data-autofocus="" onClick={onClose}>{t("apps.rm.keep")}</Button>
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

function ToneRow({ row, onTone, onAsk }: { row: AppRow; onTone(tone: Tone): void; onAsk(): void }) {
  const { t } = useT();
  return (
    <li className="apps-row" data-app={row.key}>
      <span className="apps-tile" aria-hidden="true">
        <Icon name={row.kind === "site" ? "world" : "device-desktop"} size={16} />
      </span>
      <span className="apps-row__text">
        <b>{row.name}</b>
        <span>{row.kind === "site" ? t("apps.kindSite") : t("apps.kindApp")}</span>
      </span>
      <ToneSegmented label={t("apps.toneFor", { name: row.name })} value={row.tone} onChange={onTone} />
      <IconButton name="trash" size={28} label={t("apps.removeLabel", { name: row.name })} onClick={onAsk} />
    </li>
  );
}

function AddButtons({ onAdd }: { onAdd(kind: AppKind): void }) {
  const { t } = useT();
  return (
    <>
      <Button onClick={() => onAdd("site")}>{t("apps.addSite")}</Button>
      <Button variant="primary" iconLeft="plus" onClick={() => onAdd("app")}>
        {t("apps.addApp")}
      </Button>
    </>
  );
}

/** The switch for the rewrite pass; the writer itself is set up under Advanced. */
function Polish({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const { view } = useSpeechModels();
  const on = s.settings.rewrite.enabled;
  const ready = s.settings.rewriteWriter === "local" ? !!view?.writer?.installed : s.rewriteKey;
  return (
    <div className="lm-card">
      <SettingRow
        label={t("apps.polish")}
        description={on && !ready ? t("apps.polishNeeds") : t("apps.polishDesc")}
        control={<Toggle aria-label={t("apps.polish")} checked={on} onChange={(enabled) => void patchDictation({ rewrite: { enabled } })} />}
      />
    </div>
  );
}

const WRITERS = ["local", "openai"] as const;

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

function Advanced({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const { view } = useSpeechModels();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<{ style?: CustomStyle } | null>(null);
  const { styles, rewriteWriter } = s.settings;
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
          <SettingRow
            className="lm-row--control"
            label={t("apps.adv.writer")}
            description={t("apps.adv.writerDesc")}
            control={
              <Select
                label={t("apps.adv.writer")}
                value={rewriteWriter}
                onChange={(v) => void patchDictation({ rewriteWriter: v as (typeof WRITERS)[number] })}
                options={WRITERS.map((w) => ({ value: w, label: t(w === "local" ? "apps.adv.local" : "apps.adv.openai") }))}
              />
            }
          />
          {rewriteWriter === "local" && writer ? <WriterDownload w={writer} /> : null}
          {styles.map((c) => (
            <SettingRow
              key={c.id}
              label={t("apps.adv.styles")}
              description={c.line || c.name}
              control={
                <div className="apps-adv__end">
                  <span>{c.name}</span>
                  <Button onClick={() => setStyle({ style: c })}>{t("apps.adv.edit")}</Button>
                </div>
              }
            />
          ))}
          <SettingRow
            className="lm-row--control"
            label={t("apps.adv.styles")}
            control={
              <Button iconLeft="plus" disabled={styles.length >= MAX_STYLES} onClick={() => setStyle({})}>
                {t("apps.adv.addStyle")}
              </Button>
            }
          />
          {s.rewriteKey ? (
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

const HIDDEN = "speakkit.apps.hidden";
/** A corrupt stored value means nothing is hidden: the apps show again and a removal writes a fresh value. */
const readHidden = (): Hidden => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HIDDEN) ?? "{}");
    return v && typeof v === "object" ? (v as Hidden) : {};
  } catch {
    return {};
  }
};

function Loaded({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const tones = s.settings.appTones;
  // Latest tones, so two quick edits build on each other instead of on the render-time map.
  const latest = useRef(tones);
  useEffect(() => {
    latest.current = tones;
  }, [tones]);
  const edit = (fn: (c: AppTones) => Record<string, Tone>) => {
    latest.current = fn(latest.current);
    save(latest.current);
  };
  const [seen, setSeen] = useState<Seen>({});
  const [hidden, setHidden] = useState<Hidden>(readHidden);
  useEffect(() => {
    let live = true;
    void dictation.historyList(undefined).then(
      (l) => live && setSeen(seenOf(l)),
      () => live && setSeen({}),
    );
    return () => {
      live = false;
    };
  }, [s.historyCount]);
  const rows = rowsOf(tones, seen, hidden);
  const [adding, setAdding] = useState<AppKind | null>(null);
  const [removing, setRemoving] = useState<AppRow | null>(null);
  return (
    <Page title={t("apps.title")} lead={t("apps.lead")}>
      <div className="apps-hero">
        <span className="apps-hero__tile" aria-hidden="true">
          <Icon name="device-desktop" size={24} />
        </span>
        <div>
          <div className="apps-hero__title">
            <h2>{t("apps.heroTitle")}</h2>
            {rows.length > 0 ? <span>{t("apps.heroCount", { apps: rows.filter((r) => r.kind === "app").length, sites: rows.filter((r) => r.kind === "site").length })}</span> : null}
          </div>
          <p>{t("apps.heroBody")}</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="apps-empty">
          <b>{t("apps.emptyTitle")}</b>
          <p>{t("apps.emptyBody")}</p>
          <p>{t("apps.emptyOr")}</p>
          <div className="apps-empty__acts">
            <AddButtons onAdd={setAdding} />
          </div>
        </div>
      ) : (
        <section className="apps-section" aria-label={t("apps.tone")}>
          <header className="lm-section__head">
            <h3 className="lm-section__title">{t("apps.tone")}</h3>
            <p className="lm-section__desc">{t("apps.toneLead")}</p>
          </header>
          <ul className="lm-card apps-list" aria-label={t("apps.tone")}>
            {rows.map((r) => (
              <ToneRow key={r.key} row={r} onTone={(tone) => edit((c) => withTone(c, r.key, tone))} onAsk={() => setRemoving(r)} />
            ))}
          </ul>
          <div className="apps-add">
            <AddButtons onAdd={setAdding} />
          </div>
        </section>
      )}
      <Polish s={s} />
      <Advanced s={s} />
      {adding ? <AddAppDialog kind={adding} tones={tones} onClose={() => setAdding(null)} onAdd={(key, tone) => edit((c) => withTone(c, key, tone))} /> : null}
      {removing ? (
        <RemoveDialog
          row={removing}
          onClose={() => setRemoving(null)}
          onRemove={() => {
            const next = { ...hidden, [removing.key]: Date.now() };
            try {
              localStorage.setItem(HIDDEN, JSON.stringify(next));
            } catch {
              // Storage full or off: the app stays hidden until the page reloads; the tone is still removed.
            }
            setHidden(next);
            edit((c) => without(c, removing.key));
            setRemoving(null);
          }}
        />
      ) : null}
    </Page>
  );
}

/** Apps: the tone for each app and site, the polish switch and the writer settings. */
export function AppsPage() {
  const s = useDictation();
  const { t } = useT();
  if (!s) return <Page title={t("apps.title")} lead={t("apps.lead")}>{null}</Page>;
  return <Loaded s={s} />;
}
