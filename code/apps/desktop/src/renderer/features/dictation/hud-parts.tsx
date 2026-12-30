import { Icon, type IconName } from "@speakkit/ui";
import type { HudAction } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { dictation } from "./api";

/** The leading state circle: never clickable. */
export const Lead = ({ name, tone }: { name: IconName; tone?: "live" | "ok" | "error" }) => (
  <span className={tone ? `hud__lead hud__lead--${tone}` : "hud__lead"}>
    <Icon name={name} size={18} />
  </span>
);

/** Cancelled: a slashed circle, because an X reads as a close button (and is the cancel button while recording). */
export const Slashed = () => (
  <span className="hud__lead">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6 6l12 12" />
    </svg>
  </span>
);

/** Simpler than the "world" icon, which turns into a grid at 13px. */
const Globe = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3 12h18" />
  </svg>
);

/** The mark shown while dictated text goes to an online service. */
export function Online() {
  const { t } = useT();
  return (
    <span className="hud__fact hud__online">
      <Globe />
      <span>{t("hud.online")}</span>
    </span>
  );
}

export const Title = ({ title, caption }: { title: string; caption?: string | undefined }) => (
  <span className="hud__text">
    <span className="hud__title">{title}</span>
    {caption && <span className="hud__caption">{caption}</span>}
  </span>
);

export const Act = ({ action }: { action: { label: string; id: HudAction } }) => (
  <button type="button" className="hud__btn" onClick={(e) => (e.stopPropagation(), dictation.hudAction(action.id))}>
    {action.label}
  </button>
);

export function Cancel({ id, keyName }: { id: HudAction; keyName: string | undefined }) {
  const { t } = useT();
  return (
    <button type="button" className="hud__btn hud__btn--icon" aria-label={t("hud.cancel")} title={`${t("hud.cancel")}, ${keyName ?? "Esc"}`} onClick={() => dictation.hudAction(id)}>
      <Icon name="x" size={16} />
    </button>
  );
}
