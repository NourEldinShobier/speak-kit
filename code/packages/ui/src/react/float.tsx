import type { HTMLAttributes } from "react";
import { cx } from "./shared";

export interface FloatProps extends HTMLAttributes<HTMLDivElement> {
  /** bar: 32 px compact (HUD, voice bar, toast, bubble); player: 40 px; card: radius 12 panel (popover, menu, card). */
  kind?: "bar" | "player" | "card";
  /** White 12% ring for a dark fill. */
  dark?: boolean;
}

/** The one Float v2 surface: real 1 px inside border, one soft shadow, radius 8 (12 for a card), never fully rounded. */
export function Float({ kind = "card", dark, className, ...rest }: FloatProps) {
  return <div className={cx("lm-float", `lm-float--${kind}`, dark && "lm-float--dark", className)} {...rest} />;
}
