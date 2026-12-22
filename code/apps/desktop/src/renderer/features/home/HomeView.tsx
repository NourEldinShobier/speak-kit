import { Button, Icon } from "@speakkit/ui";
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
  recent: HistoryItem[];
  speed: number;
  /** The dictation shortcut in words; null when dictation is off. */
  hotkey: string | null;
  connectBrowser: boolean;
  tryDictation: boolean;
  /** The "Try dictation" line for a shortcut that is tapped rather than held. */
  tryKey?: "home.tryBodyTap" | "home.tryBodyDouble";
  emptyKey?: "home.emptyBodyTap" | "home.emptyBodyDouble";
  copied: string | null;
  now: number;
  onContinue(id: string): void;
  onCopy(id: string): void;
  onAdd(): void;
  onConnect(): void;
  onTry(): void;
}

/** "10 minutes ago", "1 hour ago", "yesterday" in the interface language. */
export function ago(at: number, now: number, locale: string): string {
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const min = Math.round((at - now) / 60_000);
  if (min > -60) return f.format(min, "minute");
  if (min > -1440) return f.format(Math.round(min / 60), "hour");
  return f.format(Math.round(min / 1440), "day");
}

function Row({ icon, tone, title, sub, action }: { icon: "microphone" | "world" | "keyboard"; tone?: "accent"; title: string; sub: string; action: ReactNode }) {
  return (
    <li className="home-row">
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
    </li>
  );
}

function ContinueCard({ doc, speed, onContinue }: { doc: DocMeta; speed: number; onContinue(id: string): void }) {
  const { t } = useT();
  const percent = Math.round(doc.progress.fraction * 100);
  return (
    <section className="home-hero home-continue" data-testid="home-continue">
      <span className="home-hero__tile" aria-hidden>
        <Icon name="headphones" size={20} />
      </span>
      <div className="home-continue__body">
        <p className="home-kicker">{t("home.continueKicker")}</p>
        <h2 dir="auto">{doc.title}</h2>
        <p className="home-continue__meta">
          <span>{t("home.timeLeft", { left: clock(leftMs(doc, speed)), total: clock(estimateMs(doc.wordCount, speed)) })}</span>
          <span>{percent}%</span>
        </p>
        <progress className="home-continue__bar" max={100} value={percent} aria-label={doc.title} />
      </div>
      <Button variant="primary" size="lg" iconLeft="player-play" onClick={() => onContinue(doc.id)}>
        {t("home.continue")}
      </Button>
    </section>
  );
}

export function HomeView(p: HomeViewProps) {
  const { t, locale, label } = useT();
  const empty = !p.doc && p.recent.length === 0;
  return (
    <Page title={label("page.home", "Home")} lead={t(empty ? "home.welcome" : "home.back")}>
      {p.doc && <ContinueCard doc={p.doc} speed={p.speed} onContinue={p.onContinue} />}
      {empty && (
        <section className="home-hero home-empty" data-testid="home-empty">
          <span className="home-hero__tile" aria-hidden>
            <Icon name="headphones" size={20} />
          </span>
          <h2>{t("home.emptyTitle")}</h2>
          <p>{p.hotkey ? t(p.emptyKey ?? "home.emptyBody", { key: p.hotkey }) : t("home.emptyBodyNoKey")}</p>
          <Button variant="primary" size="lg" iconLeft="plus" onClick={p.onAdd}>
            {t("home.add")}
          </Button>
        </section>
      )}
      {p.recent.length > 0 && (
        <section>
          <h2 className="home-title">{t("home.recent")}</h2>
          <ul className="home-list">
            {p.recent.map((i) => (
              <Row
                key={i.id}
                icon="microphone"
                title={i.text}
                sub={[rowApp(i) || "Speak Kit", ago(i.at, p.now, locale)].join(", ")}
                action={
                  <Button size="sm" aria-label={t("home.copyNamed", { text: entryLabel(i.text) })} onClick={() => p.onCopy(i.id)}>
                    {t(p.copied === i.id ? "home.copied" : "home.copy")}
                  </Button>
                }
              />
            ))}
          </ul>
        </section>
      )}
      {(p.connectBrowser || p.tryDictation) && (
        <section data-testid="home-setup">
          <h2 className="home-title">{t("home.finish")}</h2>
          <ul className="home-list">
            {p.connectBrowser && <Row icon="world" tone="accent" title={t("home.browserTitle")} sub={t("home.browserBody")} action={<Button size="sm" onClick={p.onConnect}>{t("home.connect")}</Button>} />}
            {p.tryDictation && p.hotkey && <Row icon="keyboard" tone="accent" title={t("home.tryTitle")} sub={t(p.tryKey ?? "home.tryBody", { key: p.hotkey })} action={<Button size="sm" onClick={p.onTry}>{t("home.try")}</Button>} />}
          </ul>
        </section>
      )}
    </Page>
  );
}
