import { IconButton, NavItem, NavSection, SidebarNav } from "@speakkit/ui";
import type { AppState, Page } from "../shared/ipc";
import { hotkeyText } from "../shared/dictation/keys";
import { useDictation } from "./features/dictation-bridge";
import { ExportPill } from "./features/export";
import { useDocCount } from "./features/library/useLibrary";
import { FOOT, MENU, sidebarPage, type MenuItemDef } from "./routes";
import { useT } from "./i18n";

export interface SidebarProps {
  s: AppState;
  hidden: boolean;
  page: Page;
  go(page: Page): void;
  onSearch(): void;
  onOpenExport(jobId: string): void;
}

/** A nav link that stays a button for the keyboard but never changes the URL hash. */
const Link = ({ href, onActivate, ...rest }: { href: string; onActivate(): void } & Omit<React.ComponentProps<typeof NavItem>, "href" | "onClick">) => (
  <NavItem
    {...rest}
    href={href}
    onClick={(e) => {
      e.preventDefault();
      onActivate();
    }}
  />
);

function ShortcutCard({ s, onOpen }: { s: AppState; onOpen(): void }) {
  const { t } = useT();
  const d = s.config.dictation;
  return (
    <button type="button" className="sk-side__card" onClick={onOpen}>
      <b>{t(d.mode === "toggle" ? "nav.tap" : d.mode === "double-tap" ? "nav.double" : "nav.hold", { key: hotkeyText(d.hotkey, s.platform) })}</b>
      <span>{t("nav.holdSub")}</span>
    </button>
  );
}

/** The left column: header with search, the grouped pages, then the dictation shortcut and General at the foot. */
export function Sidebar(p: SidebarProps) {
  const { t, label } = useT();
  // No badge for zero: the first day shows no counts.
  const counts: Partial<Record<Page, number>> = { library: useDocCount(p.page), history: useDictation()?.historyCount ?? 0 };
  const row = (n: MenuItemDef) => (
    <Link key={n.page} badge={counts[n.page] || undefined} icon={n.icon} title={label(`page.${n.page}`, n.label)} href={`#${n.page}`} selected={sidebarPage(p.page) === n.page} onActivate={() => p.go(n.page)}>
      {label(`page.${n.page}`, n.label)}
    </Link>
  );
  return (
    <aside className="sk-side" hidden={p.hidden}>
      <SidebarNav label={t("nav.main")}>
        <div className="sk-side__head">
          <span className="sk-side__title">Speak Kit</span>
          <IconButton name="search" label={t("title.search")} size={28} onClick={p.onSearch} />
        </div>
        {MENU.map((g) => (
          <div key={g.group} style={{ display: "contents" }}>
            {g.group && <NavSection>{label(`group.${g.group}`, g.group)}</NavSection>}
            {g.items.filter((n) => !n.under).map(row)}
          </div>
        ))}
        <div className="sk-side__spacer" />
        <ExportPill s={p.s} onOpen={p.onOpenExport} />
        <ShortcutCard s={p.s} onOpen={() => p.go("dictation")} />
        {row(FOOT)}
      </SidebarNav>
    </aside>
  );
}
