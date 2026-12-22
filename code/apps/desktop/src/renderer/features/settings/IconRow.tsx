import type { ReactNode } from "react";
import { Icon } from "@speakkit/ui";
import type { IconName } from "@speakkit/ui";

export type Tint = "blue" | "purple" | "amber" | "grey" | "green";

/** A settings row with a 32 px tinted icon tile, the shape every page of the redesign uses. */
export function IconRow({ icon, tint, label, description, control, ...rest }: { icon: IconName; tint: Tint; label: string; description: string; control: ReactNode } & Record<string, unknown>) {
  return (
    <div className="lm-row lm-row--icon" {...rest}>
      <span className={`sk-tile sk-tile--${tint}`} aria-hidden="true">
        <Icon name={icon} />
      </span>
      <div className="lm-row__text">
        <div className="lm-row__label">{label}</div>
        <div className="lm-row__desc">{description}</div>
      </div>
      <div className="lm-row__control">{control}</div>
    </div>
  );
}
