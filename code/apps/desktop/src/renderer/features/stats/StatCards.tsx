import { Icon, type IconName } from "@speakkit/ui";
import "./stats.css";

export interface Stat {
  label: string;
  value: string;
  unit?: string;
  /** The pill under the number. */
  note: string;
  icon: IconName;
  /** Colour of the icon tile. */
  tone: "blue" | "green" | "purple";
  /** Green pill (good news) or grey. */
  good?: boolean;
  /** Accent pill (something waits for the user). */
  accent?: boolean;
}

/** Three cards: label, icon tile, big number and a pill. */
export function StatCards({ stats }: { stats: Stat[] }) {
  return (
    <div className="sk-stats">
      {stats.map((s) => (
        <div key={s.label} className="sk-stat" data-testid="stat-card">
          <div className="sk-stat__top">
            <span>{s.label}</span>
            <span className={`sk-stat__tile sk-stat__tile--${s.tone}`}>
              <Icon name={s.icon} size={16} />
            </span>
          </div>
          <p className="sk-stat__value">
            {s.value}
            {s.unit ? <small>{s.unit}</small> : null}
          </p>
          <span className={`sk-stat__pill${s.good ? " sk-stat__pill--good" : s.accent ? " sk-stat__pill--accent" : ""}`}>{s.note}</span>
        </div>
      ))}
    </div>
  );
}
