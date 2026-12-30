import { Button, DropdownMenuItem, Icon, IconButton } from "@speakkit/ui";
import { ContextMenuOnly, useRowMenu } from "../row-menu/RowMenu";
import type { ReactNode } from "react";
import type { HistoryItem } from "../../../shared/dictation/contract";
import type { DocMeta } from "../../../shared/library/contract";
import "../../../shared/i18n/packs/home";
import { useT } from "../../i18n";
import { entryLabel, rowApp } from "../dictation/model";
import { clock, estimateMs, leftMs } from "../library/model";
import { Page } from "../../ui";
import "./home.css";

export interface HomeViewProps {
  /** The reading to continue, if one is started and not finished. */
  doc: DocMeta | undefined;
  /** The newest reading never opened; shown when there is nothing to continue. */
  fresh: DocMeta | undefined;
  /** The library holds nothing at all. */
  noDocs: boolean;
  recent: HistoryItem[];
  speed: number;
  /** The dictation shortcut in words; null when dictation is off. */
  hotkey: string | null;
  /** How long dictations are kept, for the line under them. */
  retention: "off" | "24h" | "7d" | "30d" | "forever";
  connectBrowser: boolean;
  tryDictation: boolean;
  /** The "Try dictation" line for a shortcut that is tapped rather than held. */
  tryKey?: "home.tryBodyTap" | "home.tryBodyDouble";
  copied: string | null;
  now: number;
  onContinue(id: string): void;
  onCopy(id: string): void;
  onAdd(): void;
  onConnect(): void;
  onTry(): void;
  onHistory(): void;
}

/** "10 minutes ago", "1 hour ago", "yesterday" in the interface language. */
export function ago(at: number, now: number, locale: string): string {
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const min = Math.round((at - now) / 60_000);
  if (min > -60) return f.format(min, "minute");
  if (min > -1440) return f.format(Math.round(min / 60), "hour");
  return f.format(Math.round(min / 1440), "day");
}

/** "today", "yesterday", "3 days ago": whole calendar days. */
function dayAgo(at: number, now: number, locale: string): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(Math.min(0, Math.round((day(at) - day(now)) / 86_400_000)), "day");
}

const KEPT = { off: "home.kept", "24h": "home.kept24h", "7d": "home.kept7d", "30d": "home.kept30d", forever: "home.kept" } as const;

function Row({ icon, tone, title, sub, action, copy }: { icon: "microphone" | "world"; tone?: "accent"; title: string; sub: string; action: ReactNode; copy?: { label: string; run(): void } }) {
  const menu = useRowMenu();
  return (
    <li className="home-row" {...(copy && menu.rowProps)}>
      <span className="home-tile" data-tone={tone} aria-hidden>
        <Icon name={icon} size={16} />
      </span>
      <div className="home-row__body">
        <p className="home-row__title" dir="auto">
          {title}
        </p>
        <p className="home-row__sub">{sub}</p>
      </div>
      {action}
      {copy && (
        <ContextMenuOnly menu={menu} label={copy.label}>
          <DropdownMenuItem icon="copy" onSelect={copy.run}>
            {copy.label}
          </DropdownMenuItem>
        </ContextMenuOnly>
      )}
    </li>
  );
}

/** The one card at the top: a reading to continue, a new one, or the invitation to add one. */
function Hero({ p }: { p: HomeViewProps }) {
  const { t, locale } = useT();
  const doc = p.doc ?? p.fresh;
  if (!doc) {
    if (!p.noDocs) return null;
    return (
      <div className="home-tray">
        <section className="home-card home-empty" data-testid="home-empty">
          <span className="home-hero__tile" aria-hidden>
            <Icon name="headphones" size={20} />
          </span>
          <h2>{t("home.emptyTitle")}</h2>
          <p>{t("home.emptyBody")}</p>
          <Button variant="primary" size="lg" iconLeft="plus" onClick={p.onAdd}>
            {t("home.add")}
          </Button>
        </section>
      </div>
    );
  }
  const going = doc === p.doc;
  const minutes = Math.max(1, Math.round(estimateMs(doc.wordCount, p.speed) / 60_000));
  return (
    <div className="home-tray">
      <section className="home-card home-hero" data-testid={going ? "home-continue" : "home-new"}>
        <span className="home-hero__tile" aria-hidden>
          <Icon name="headphones" size={20} />
        </span>
        <div className="home-hero__body">
          <p className="home-kicker">{t(going ? "home.continueKicker" : "home.newKicker")}</p>
          <h2 dir="auto">{doc.title}</h2>
          {going ? (
            <p className="home-progress">
              <progress max={100} value={Math.round(doc.progress.fraction * 100)} aria-label={doc.title} />
              <span>{t("home.timeLeft", { left: clock(leftMs(doc, p.speed)) })}</span>
            </p>
          ) : (
            <p className="home-hero__meta">{t("home.newMeta", { kind: t(`home.kind.${doc.source}`), when: dayAgo(doc.addedAt, p.now, locale), n: minutes })}</p>
          )}
        </div>
        <Button variant="primary" size="lg" iconLeft="player-play" onClick={() => p.onContinue(doc.id)}>
          {t(going ? "home.continue" : "home.listen")}
        </Button>
      </section>
    </div>
  );
}

function leadKey(p: HomeViewProps) {
  if (p.doc) return "home.back";
  if (p.fresh) return "home.fresh";
  return p.noDocs ? "home.welcome" : "home.back";
}

export function HomeView(p: HomeViewProps) {
  const { t, locale, label } = useT();
  const lead = leadKey(p);
  return (
    <Page title={label("page.home", "Home")} lead={t(lead)}>
      <Hero p={p} />
      {p.recent.length > 0 && (
        <section>
          <h2 className="home-title">{t("home.recent")}</h2>
          <div className="home-tray">
            <ul className="home-card home-list">
              {p.recent.map((i) => (
                <Row
                  key={i.id}
                  icon="microphone"
                  title={i.text}
                  copy={{ label: t("home.copyNamed", { text: entryLabel(i.text) }), run: () => p.onCopy(i.id) }}
                  sub={[rowApp(i) || "Speak Kit", ago(i.at, p.now, locale)].join(locale === "ar" ? "، " : ", ")}
                  action={
                    <IconButton
                      name={p.copied === i.id ? "check" : "copy"}
                      size={32}
                      label={p.copied === i.id ? t("home.copied") : t("home.copyNamed", { text: entryLabel(i.text) })}
                      onClick={() => p.onCopy(i.id)}
                    />
                  }
                />
              ))}
            </ul>
            <div className="home-foot">
              <span>{t(KEPT[p.retention])}</span>
              <button type="button" className="home-link" onClick={p.onHistory}>
                {t("home.seeAll")}
                <Icon name="chevron-right" size={14} />
              </button>
            </div>
          </div>
        </section>
      )}
      {(p.connectBrowser || (p.tryDictation && p.hotkey)) && (
        <section data-testid="home-setup">
          <h2 className="home-title">{t("home.finish")}</h2>
          <div className="home-tray">
            <ul className="home-card home-list">
              {p.connectBrowser && (
                <Row
                  icon="world"
                  tone="accent"
                  title={t("home.browserTitle")}
                  sub={t("home.browserBody")}
                  action={
                    <Button size="sm" onClick={p.onConnect}>
                      {t("home.connect")}
                    </Button>
                  }
                />
              )}
              {p.tryDictation && p.hotkey && (
                <Row
                  icon="microphone"
                  tone="accent"
                  title={t("home.tryTitle")}
                  sub={t(p.tryKey ?? "home.tryBody", { key: p.hotkey })}
                  action={
                    <Button size="sm" onClick={p.onTry}>
                      {t("home.try")}
                    </Button>
                  }
                />
              )}
            </ul>
          </div>
        </section>
      )}
    </Page>
  );
}
