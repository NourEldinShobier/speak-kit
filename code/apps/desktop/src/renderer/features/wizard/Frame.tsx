import { useEffect, useRef, type ReactNode } from "react";
import { Button, Icon, Logo } from "@speakkit/ui";
import { useT } from "../../i18n";

const CHIPS = ["setup.chipWelcome", "setup.chipModel", "setup.chipBrowser"] as const;
/** The five setup screens show under three chips: welcome, speech model (download and dictation), browser (connect and done). */
const chipAt = (at: number) => (at <= 0 ? 0 : at <= 2 ? 1 : 2);

function Chips({ at }: { at: number }) {
  const { t } = useT();
  const cur = chipAt(at);
  return (
    <ol className="sk-chips">
      {CHIPS.map((c, i) => (
        <li key={c} aria-current={i === cur ? "step" : undefined} className={`sk-chip${i === cur ? " is-active" : ""}${i < cur ? " is-done" : ""}`}>
          <span className="sk-chip__mark">{i < cur ? <Icon name="check" size={12} /> : i + 1}</span>
          {t(c)}
        </li>
      ))}
    </ol>
  );
}

/** Setup window frame: header with stepper chips, white body with a hero card, and a footer with a note on the left and the actions on the right. */
export function Frame({ at, title, sub, foot, children }: { at: number; title: string; sub: ReactNode; foot: ReactNode; children?: ReactNode }) {
  const { t } = useT();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []); // a new screen starts at its heading, so keyboard and screen-reader users are not left on a removed control
  return (
    <div className="sk-setup">
      <div className="sk-setup__head">
        <div className="sk-setup__title">
          <Logo size={24} />
          {t("setup.title")}
        </div>
        <Chips at={at} />
      </div>
      <div className="sk-setup__scroll">
        <div className="sk-setup__col">
          <div className="sk-hero">
            <span className="sk-hero__logo">
              <Logo size={40} />
            </span>
            <div>
              <h1 ref={heading} tabIndex={-1}>{title}</h1>
              <p>{sub}</p>
            </div>
          </div>
          {children}
        </div>
      </div>
      <div className="sk-setup__foot">{foot}</div>
    </div>
  );
}

/** Footer: the note on the left (default: nothing leaves the computer), Back then the primary action on the right. */
export function Foot({ back, note, children }: { back?: ReactNode; note?: ReactNode; children: ReactNode }) {
  const { t } = useT();
  return (
    <>
      <span className="sk-setup__note">{note ?? t("setup.note")}</span>
      <div>
        {back}
        {children}
      </div>
    </>
  );
}

export function Back({ onClick, label }: { onClick(): void; label?: string }) {
  const { t } = useT();
  return (
    <Button variant="secondary" onClick={onClick}>
      {label ?? t("setup.back")}
    </Button>
  );
}
