import { useEffect, useRef, useState } from "react";
import { Button, Icon, IconButton, SettingRow, Toggle } from "@speakkit/ui";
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

function StyleButton({ label, id, all, onClick }: { label: string; id: string; all: StyleOption[]; onClick(): void }) {
  // A deleted custom style writes as Tidy, so it reads as Tidy too.
  const name = (all.find((s) => s.id === id) ?? all.find((s) => s.id === "tidy"))?.name;
  return (
    <Button className="ws-style" iconRight="chevron-down" aria-haspopup="dialog" aria-label={`${label}: ${name}`} onClick={onClick}>
      {name}
    </Button>
  );
}

/** How dictated text is written: the polish switch, one style for everything and optional styles per app or site. */
export function WritingStyles({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const { view } = useSpeechModels();
  const { appTones, rewriteDefault, rewriteWriter, rewrite, styles } = s.settings;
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
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<AppRow | "all" | null>(null);
  const [removing, setRemoving] = useState<AppRow | null>(null);
  const groups = styleGroups(t, styles);
  const all = groups.flatMap((g) => g.items);
  const general = rewriteDefault === "off" ? "tidy" : rewriteDefault;
  // Polish with no general style would leave every unlisted app untouched, so the switch sets one.
  const on = rewrite.enabled && rewriteDefault !== "off";
  const writer = view?.writer;
  return (
    <section className="ws" aria-labelledby="ws-title">
      <div>
        <h3 id="ws-title">{t("apps.written")}</h3>
        <p>{t("apps.writtenLead")}</p>
      </div>
      <div className="lm-card">
        <SettingRow
          label={t("apps.polish")}
          description={on && rewriteWriter !== "local" && !s.rewriteKey ? t("apps.polishNeeds") : t("apps.polishDesc")}
          control={<Toggle aria-label={t("apps.polish")} checked={on} onChange={(enabled) => void patchDictation(enabled ? { rewrite: { enabled }, rewriteDefault: general } : { rewrite: { enabled } })} />}
        />
        {on && rewriteWriter === "local" && writer && !writer.installed ? <WriterDownload w={writer} /> : null}
        <SettingRow
          className="lm-row--control"
          label={t("apps.general")}
          description={t("apps.generalDesc")}
          control={<StyleButton label={t("apps.general")} id={general} all={all} onClick={() => setPicking("all")} />}
        />
      </div>
      <div className="lm-card">
        <SettingRow
          className="lm-row--control"
          label={t("apps.perApp")}
          description={t("apps.perAppDesc")}
          control={
            <Button iconLeft="plus" onClick={() => setAdding(true)}>
              {t("apps.add.title")}
            </Button>
          }
        />
        <ul className="ws-list">
          {rowsOf(appTones).map((row) => (
            <li className="ws-row" key={row.id} data-app={row.id}>
              <span className="ws-tile" data-kind={row.kind} aria-hidden="true">
                <Icon name={row.kind === "site" ? "world" : "message"} size={16} />
              </span>
              <span className="ws-row__text">
                <b>{row.name}</b>
                <span>{row.kind === "site" ? t("apps.kindSite") : t("apps.kindApp")}</span>
              </span>
              <StyleButton label={t("apps.styleFor", { name: row.name })} id={row.style} all={all} onClick={() => setPicking(row)} />
              <IconButton name="trash" size={28} label={t("apps.removeLabel", { name: row.name })} onClick={() => setRemoving(row)} />
            </li>
          ))}
        </ul>
      </div>
      <Advanced s={s} />
      {adding ? <AddAppDialog styles={appTones} groups={groups} initial={general} onClose={() => setAdding(false)} onAdd={(app, style) => edit((c) => withStyle(c, app, style))} /> : null}
      {picking ? (
        <StylePickDialog
          title={picking === "all" ? t("apps.general") : t("apps.styleFor", { name: picking.name })}
          value={picking === "all" ? general : picking.style}
          groups={groups}
          onClose={() => setPicking(null)}
          onPick={(id) => (picking === "all" ? void patchDictation({ rewriteDefault: id }) : edit((c) => withStyle(c, picking.id, id)))}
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
    </section>
  );
}
