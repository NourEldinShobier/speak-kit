import type { ReactNode } from "react";

/** A banner inside a settings card, in a padded strip so it does not touch the card's edges. Every notice in a card uses it. */
export function NoticeStrip({ children }: { children: ReactNode }) {
  return <div className="dict-notice">{children}</div>;
}
