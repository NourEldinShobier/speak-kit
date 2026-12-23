import { useEffect, useState } from "react";
import { Icon, IconButton, Kbd, Popover, onArrowKeys } from "@speakkit/ui";
import type { AppState } from "../shared/ipc";
import { useT } from "./i18n";
import { RecordingSlot } from "./RecordingSlot";
import { UpdatePill } from "./UpdateCard";

function Bell({ s }: { s: AppState }) {
  const { t: tr, locale } = useT();
  const [seen, setSeen] = useState(0);
  const newest = s.activity[0]?.id ?? 0;
  return (
    <span className="sk-bell">
      <Popover
        title={tr("notify.title")}
        side="bottom"
        align="end"
        width={300}
        // 8 px under the bell (the 28 px button sits 8 px above the bar's edge).
        sideOffset={8}
        className="sk-notify"
        onOpenChange={(o) => o && setSeen(newest)}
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
                <span>{a.body}</span>
                <time dateTime={new Date(a.atMs).toISOString()}>{new Date(a.atMs).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</time>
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
  menuOpen: boolean;
  onToggleSide(): void;
  onSearch(): void;
  /** The recording page is open: it shows what the chip would. */
  onRecordingPage: boolean;
  /** General shows the update in its own card, so the pill steps aside there. */
  onGeneralPage?: boolean;
  onOpenMeeting(id: string): void;
  onOpenRecording(): void;
}

/** False while another window has the focus: the bar's content dims like a native one. */
function useWindowActive(): boolean {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const on = () => setActive(true);
    const off = () => setActive(false);
    window.addEventListener("focus", on);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focus", on);
      window.removeEventListener("blur", off);
    };
  }, []);
  return active;
}

/** Looks like a field, is a button: it opens the command palette. */
function SearchButton({ platform, onClick }: { platform: string; onClick(): void }) {
  const { t } = useT();
  return (
    <button type="button" className="sk-search" title={t("title.search")} aria-keyshortcuts="Control+K Meta+K" onClick={onClick}>
      <Icon name="search" />
      <span>
        {/* The bar stays left to right; the words keep the order of their own language. */}
        <bdi>{t("bar.search")}</bdi>
      </span>
      <Kbd>{platform === "darwin" ? "\u2318 K" : "Ctrl K"}</Kbd>
    </button>
  );
}

/** The 44 px bar: menu toggle and history, search, update pill, recording chip and notifications. */
export function TitleBar(p: TitleBarProps) {
  const { t } = useT();
  const active = useWindowActive();
  return (
    <header className="sk-title" data-inactive={active ? undefined : ""}>
      <div className="sk-title__l">
        <IconButton name="layout-sidebar" label={t("nav.menu")} size={28} aria-expanded={p.menuOpen} data-menu-toggle="" onClick={p.onToggleSide} />
        <IconButton name="chevron-left" label={t("title.back")} size={28} disabled={!p.canBack} onClick={p.onBack} />
        <IconButton name="chevron-right" label={t("title.forward")} size={28} disabled={!p.canFwd} onClick={p.onFwd} />
      </div>
      <SearchButton platform={p.s.platform} onClick={p.onSearch} />
      <div className="sk-title__r">
        {p.onGeneralPage ? null : <UpdatePill s={p.s} />}
        <span className="sk-title__rec">
          <RecordingSlot hidden={p.onRecordingPage} onOpenMeeting={p.onOpenMeeting} onOpenRecording={p.onOpenRecording} />
        </span>
        <Bell s={p.s} />
      </div>
    </header>
  );
}
