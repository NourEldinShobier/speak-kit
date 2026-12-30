import { useEffect, useRef, useState } from "react";
import { Button, Icon, IconButton, Modal, Segmented, SettingRow } from "@speakkit/ui";
import "../../../shared/i18n/packs/apps";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { patchDictation } from "../dictation-bridge";
import { useSpeechModels } from "../engines";
import { WriterDownload } from "../modes";
import { Advanced } from "./Advanced";
import { AddAppDialog, RemoveDialog, StylePickDialog } from "./dialogs";
import { rowsOf, styleGroups, withStyle, without, type AppRow, type AppStyles, type StyleOption } from "./model";
import "./app-styles.css";

const SHOWN = ["tidy", "message", "email"];

function segmentOf(on: boolean, id: string) {
  if (!on) return "off";
  return SHOWN.includes(id) ? id : "more";
}

/** The one Writing style control: As spoken, three common styles, or any other style under More. */
export function WritingStyleRow({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const { view } = useSpeechModels();
  const { rewriteDefault, rewriteWriter, rewrite, styles } = s.settings;
  const [picking, setPicking] = useState(false);
  const on = rewrite.enabled && rewriteDefault !== "off";
  const value = segmentOf(on, rewriteDefault);
  const set = (id: string) => void patchDictation({ rewrite: { enabled: true }, rewriteDefault: id });
  const choose = (id: string) => {
    if (id === "more") setPicking(true);
    else if (id === "off") void patchDictation({ rewriteDefault: "off" });
    else set(id);
  };
  const needsKey = on && rewriteWriter !== "local" && !s.rewriteKey;
  const writer = view?.writer;
  return (
    <div>
      <SettingRow
        className={`lm-row--control dp-style${on ? "" : " dp-style--off"}${needsKey ? " dp-style--warn" : ""}`}
        label={t("dp.style")}
        description={needsKey ? t("apps.polishNeeds") : t(on ? "dp.styleSub" : "dp.styleOff")}
        control={
          <Segmented
            label={t("dp.style")}
            value={value}
            onChange={choose}
            items={[{ id: "off", label: t("dp.asSpoken") }, ...SHOWN.map((id) => ({ id, label: t(`apps.style.${id as "tidy"}`) })), { id: "more", label: t("dp.styleMore") }]}
          />
        }
      />
      {on && rewriteWriter === "local" && writer && !writer.installed ? <WriterDownload w={writer} /> : null}
      {picking ? <StylePickDialog title={t("dp.style")} value={rewriteDefault} groups={styleGroups(t, styles)} onClose={() => setPicking(false)} onPick={set} /> : null}
    </div>
  );
}

function StyleButton({ label, id, all, onClick }: { label: string; id: string; all: StyleOption[]; onClick(): void }) {
  // A deleted custom style writes as Tidy, so it reads as Tidy too.
  const name = (all.find((s) => s.id === id) ?? all.find((s) => s.id === "tidy"))?.name;
  return (
    <Button className="ws-style" iconRight="chevron-down" aria-haspopup="dialog" aria-label={`${label}: ${name}`} onClick={onClick}>
      {name}
    </Button>
  );
}

function useToneEdit(appTones: AppStyles) {
  // Latest map, so two quick edits build on each other instead of on the render-time one.
  const latest = useRef<AppStyles>(appTones);
  useEffect(() => {
    latest.current = appTones;
  }, [appTones]);
  const edit = (fn: (c: AppStyles) => Record<string, string>) => {
    const next = fn(latest.current);
    latest.current = next;
    void patchDictation({ appTones: next });
  };
  return edit;
}

interface AppListProps {
  tones: AppStyles;
  all: StyleOption[];
  onAdd(): void;
  onPick(row: AppRow): void;
  onRemove(row: AppRow): void;
}

function AppList({ tones, all, onAdd, onPick, onRemove }: AppListProps) {
  const { t } = useT();
  return (
    <div className="lm-card">
      <SettingRow
        className="lm-row--control"
        label={t("apps.perApp")}
        description={t("apps.perAppDesc")}
        control={
          <Button iconLeft="plus" onClick={onAdd}>
            {t("apps.add.title")}
          </Button>
        }
      />
      <ul className="ws-list">
        {rowsOf(tones).map((row) => (
          <li className="ws-row" key={row.id} data-app={row.id}>
            <span className="ws-tile" data-kind={row.kind} aria-hidden="true">
              <Icon name={row.kind === "site" ? "world" : "message"} size={16} />
            </span>
            <span className="ws-row__text">
              <b>{row.name}</b>
              <span>{row.kind === "site" ? t("apps.kindSite") : t("apps.kindApp")}</span>
            </span>
            <StyleButton label={t("apps.styleFor", { name: row.name })} id={row.style} all={all} onClick={() => onPick(row)} />
            <IconButton name="trash" size={28} label={t("apps.removeLabel", { name: row.name })} onClick={() => onRemove(row)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Styles for apps and sites, with the person's own styles folded under Advanced. */
export function AppStylesDialog({ s, onClose }: { s: DictationStatus; onClose(): void }) {
  const { t } = useT();
  const { appTones, rewriteDefault, styles } = s.settings;
  const edit = useToneEdit(appTones);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<AppRow | null>(null);
  const [removing, setRemoving] = useState<AppRow | null>(null);
  const groups = styleGroups(t, styles);
  const all = groups.flatMap((g) => g.items);
  const general = rewriteDefault === "off" ? "tidy" : rewriteDefault;
  return (
    <Modal open onClose={onClose} title={t("dp.appStyles")} width={520} footer={<Button onClick={onClose}>{t("vp.done")}</Button>}>
      <div className="ws">
        <AppList tones={appTones} all={all} onAdd={() => setAdding(true)} onPick={setPicking} onRemove={setRemoving} />
        <Advanced s={s} />
      </div>
      {adding ? <AddAppDialog styles={appTones} groups={groups} initial={general} onClose={() => setAdding(false)} onAdd={(app, style) => edit((c) => withStyle(c, app, style))} /> : null}
      {picking ? (
        <StylePickDialog
          title={t("apps.styleFor", { name: picking.name })}
          value={picking.style}
          groups={groups}
          onClose={() => setPicking(null)}
          onPick={(id) => edit((c) => withStyle(c, picking.id, id))}
        />
      ) : null}
      {removing ? (
        <RemoveDialog
          row={removing}
          onClose={() => setRemoving(null)}
          onRemove={() => {
            edit((c) => without(c, removing.id));
            setRemoving(null);
          }}
        />
      ) : null}
    </Modal>
  );
}
