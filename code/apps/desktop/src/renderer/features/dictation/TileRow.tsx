import type { ReactNode } from "react";
import { Icon, type IconName } from "@speakkit/ui";

export type TileTone = "blue" | "green" | "amber" | "purple";

/** A settings row with a 32 px tinted icon tile on the left; the shape of every row in the Dictation card. */
export function TileRow({ icon, tone, label, description, control, className }: { icon: IconName; tone: TileTone; label: string; description?: string; control: ReactNode; className?: string }) {
  return (
    <div className={`lm-row dp-row${className ? ` ${className}` : ""}`}>
      <span className={`dp-tile dp-tile--${tone}`} aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <div className="lm-row__text">
        <div className="lm-row__label">{label}</div>
        {description ? <div className="lm-row__desc">{description}</div> : null}
      </div>
      <div className="lm-row__control">{control}</div>
    </div>
  );
}
