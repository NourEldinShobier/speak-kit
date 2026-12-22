import { IconButton, NavItem, NavSection, SidebarNav } from "@speakkit/ui";
import type { AppState, Page, SettingsSub } from "../shared/ipc";
import { ExportPill } from "./features/export";
import { filterSettingsNav, MENU, sidebarPage } from "./routes";
import { useT } from "./i18n";

export interface SidebarProps {
  s: AppState;
  hidden: boolean;
  page: Page;
  sub: SettingsSub;
  go(page: Page, sub?: SettingsSub): void;
  onCloseSettings(): void;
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

// Ids whose content now lives inside another page keep that page highlighted.
const MERGED: Record<string, string> = { accessibility: "shortcuts", storage: "privacy", whatsnew: "about" };

function SettingsNav(p: SidebarProps) {
  const { t, label } = useT();
  const groups = filterSettingsNav("");
  return (
    <SidebarNav label={t("nav.settings")}>
      <div className="sk-side__head">
        <IconButton name="arrow-left" label={t("nav.closeSettings")} size={28} onClick={p.onCloseSettings} />
        <span className="sk-side__label">{t("nav.settings")}</span>
      </div>
      {groups.map((g) => (
          <div key={g.group} style={{ display: "contents" }}>
            {g.group && <NavSection>{label(`group.${g.group}`, g.group)}</NavSection>}
            {g.items.map((it) => (
              <Link key={it.id} icon={it.icon} href={`#settings-${it.id}`} selected={(MERGED[p.sub as string] ?? p.sub) === it.id} onActivate={() => p.go("settings", it.id)}>
                {label(`sub.${it.id}`, it.label)}
              </Link>
            ))}
          </div>
        ))}
      <div className="sk-side__spacer" />
    </SidebarNav>
  );
}

function MainNav(p: SidebarProps) {
  const { t, label } = useT();
  return (
    <SidebarNav label={t("nav.main")}>
      <div className="sk-side__title">{t("nav.menu")}</div>
      {MENU.map((g) => (
        <div key={g.group} style={{ display: "contents" }}>
          <NavSection>{label(`group.${g.group}`, g.group)}</NavSection>
          {g.items.filter((n) => !n.under).map((n) => (
            <Link key={n.page} icon={n.icon} href={`#${n.page}`} selected={p.page !== "settings" && sidebarPage(p.page) === n.page} onActivate={() => p.go(n.page)}>
              {label(`page.${n.page}`, n.label)}
            </Link>
          ))}
        </div>
      ))}
      <div className="sk-side__spacer" />
      <ExportPill s={p.s} onOpen={p.onOpenExport} />
      <Link icon="settings" href="#settings" onActivate={() => p.go("settings", "general")}>
        {t("nav.settings")}
      </Link>
    </SidebarNav>
  );
}

/** The left column: the main pages, or the settings sections while in settings. */
export function Sidebar(p: SidebarProps) {
  return (
    <aside className="sk-side" hidden={p.hidden}>
      {p.page === "settings" ? <SettingsNav {...p} /> : <MainNav {...p} />}
    </aside>
  );
}
