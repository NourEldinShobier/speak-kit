import { Icon, Kbd, NavItem, NavSection, SidebarNav } from "@speakkit/ui";
import type { AppState, Page } from "../shared/ipc";
import { hotkeyText } from "../shared/dictation/keys";
import { dictation, useDictation } from "./features/dictation-bridge";
import { ExportPill } from "./features/export";
import { FOOT, MENU, sidebarPage, type MenuItemDef } from "./routes";
import { useT } from "./i18n";

export interface SidebarProps {
  s: AppState;
  hidden: boolean;
  page: Page;
  go(page: Page): void;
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

/** "Dictation on" at the foot of the menu: one click turns dictation off and on. In the rail it is the microphone with a dot. */
function DictationRow({ s }: { s: AppState }) {
  const { t } = useT();
  const status = useDictation();
  const on = status?.settings.enabled ?? s.config.dictation.enabled;
  const name = t(on ? "bar.dictationOn" : "bar.dictationOff");
  return (
    <button type="button" className="sk-status" data-on={on || undefined} aria-pressed={on} title={name} disabled={status ? !status.supported : false} onClick={() => void dictation.setEnabled(!on)}>
      <span className="sk-status__mark" aria-hidden="true">
        <Icon name={on ? "microphone" : "microphone-off"} size={18} />
      </span>
      <span className="sk-status__label">{name}</span>
      <Kbd>{hotkeyText(s.config.dictation.hotkey, s.platform)}</Kbd>
    </button>
  );
}

/** The left column: the grouped pages, then the dictation status and General at the foot. */
export function Sidebar(p: SidebarProps) {
  const { t, label } = useT();
  const row = (n: MenuItemDef) => (
    <Link key={n.page} icon={n.icon} title={label(`page.${n.page}`, n.label)} href={`#${n.page}`} selected={sidebarPage(p.page) === n.page} onActivate={() => p.go(n.page)}>
      {label(`page.${n.page}`, n.label)}
    </Link>
  );
  return (
    <aside className="sk-side" hidden={p.hidden}>
      <SidebarNav label={t("nav.main")}>
        {MENU.map((g) => (
          <div key={g.group} style={{ display: "contents" }}>
            {g.group && <NavSection>{label(`group.${g.group}`, g.group)}</NavSection>}
            {g.items.filter((n) => !n.under).map(row)}
          </div>
        ))}
        <div className="sk-side__spacer" />
        <ExportPill s={p.s} onOpen={p.onOpenExport} />
        <DictationRow s={p.s} />
        <div className="sk-side__rule" />
        {row(FOOT)}
      </SidebarNav>
    </aside>
  );
}
