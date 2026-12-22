import { useRef, useState } from "react";
import { Icon, IconButton, Popover, onArrowKeys } from "@speakkit/ui";
import type { AppState } from "../shared/ipc";
import { useT } from "./i18n";
import { UpdatePill } from "./UpdateCard";

function Bell({ s }: { s: AppState }) {
  const { t: tr } = useT();
  const [seen, setSeen] = useState(0);
  const anchor = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  const newest = s.activity[0]?.id ?? 0;
  return (
    <span className="sk-bell" ref={anchor}>
      <Popover
        title={tr("notify.title")}
        side="bottom"
        align="end"
        width={300}
        // The panel sits 20 px in from the window edge and 12 px under the bar, so it covers the panel corner, not the middle of the page.
        sideOffset={17}
        alignOffset={shift}
        className="sk-notify"
        onOpenChange={(o) => {
          if (!o) return;
          setSeen(newest);
          const r = anchor.current!.getBoundingClientRect();
          setShift(document.dir === "rtl" ? 20 - r.left : r.right - window.innerWidth + 20);
        }}
        trigger={(t) => <IconButton name="bell" label={tr("notify.title")} size={28} {...t} />}
      >
        {s.activity.length === 0 ? (
          <div className="sk-caughtup">
            <span className="sk-caughtup__tile" aria-hidden="true">
              <Icon name="bell" size={22} />
            </span>
            <b>{tr("title.caughtUp")}</b>
            <span>{tr("title.caughtUpHint")}</span>
          </div>
        ) : (
          <div className="sk-activity" onKeyDown={onArrowKeys(".sk-activity > div")}>
            {s.activity.map((a) => (
              <div key={a.id} tabIndex={0}>
                <b>{a.title}</b>
                <span>
                  {a.body} {new Date(a.atMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </Popover>
      {newest > seen && <i className="sk-bell__dot" />}
    </span>
  );
}

export interface TitleBarProps {
  s: AppState;
  canBack: boolean;
  canFwd: boolean;
  onBack(): void;
  onFwd(): void;
  onToggleSide(): void;
}

/** The 38 px bar: sidebar toggle and history, update pill and notifications. */
export function TitleBar(p: TitleBarProps) {
  const { t } = useT();
  return (
    <header className="sk-title">
      <div className="sk-title__l">
        <IconButton name="layout-sidebar" label={t("title.toggleSidebar")} size={28} onClick={p.onToggleSide} />
        <IconButton name="chevron-left" label={t("title.back")} size={28} disabled={!p.canBack} onClick={p.onBack} />
        <IconButton name="chevron-right" label={t("title.forward")} size={28} disabled={!p.canFwd} onClick={p.onFwd} />
      </div>
      <div />
      <div className="sk-title__r">
        <UpdatePill s={p.s} />
        <Bell s={p.s} />
      </div>
    </header>
  );
}
