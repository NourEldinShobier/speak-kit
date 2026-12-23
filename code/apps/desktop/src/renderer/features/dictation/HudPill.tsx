import { useEffect, useState, type ReactNode } from "react";
import { Icon, Spinner, type IconName } from "@speakkit/ui";
import type { HudAction, HudView } from "../../../shared/dictation/contract";
import { directionOf, resolveLocale } from "../../../shared/i18n";
import "../../../shared/i18n/packs/main";
import "../../../shared/i18n/packs/tidying";
import { LocaleProvider, useT } from "../../i18n";
import { dictation, platformName } from "./api";
import "./hud.css";

// Heights of the level bars at full volume; each bar follows the microphone level but never collapses entirely.
const BARS = [6, 12, 20, 14, 8, 18, 10];

export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setTimeout(() => setNow(Date.now()), 250);
    return () => clearTimeout(t);
  }, [now]);
  return <span className="hud__time">{clock(now - since)}</span>;
}

// Transcribing: five short bars, as drawn in the design; they ride a gentle wave (transform only, off under reduced motion).
const WAVE = [4, 7, 10, 7, 4];
const Wave = () => (
  <span className="hud__bars hud__wave" aria-hidden="true">
    {WAVE.map((h, i) => (
      <i key={i} style={{ blockSize: `${h}px` }} />
    ))}
  </span>
);

const Bars = ({ level }: { level: number }) => (
  <span className="hud__bars" aria-hidden="true">
    {BARS.map((h, i) => (
      <i key={i} style={{ blockSize: `${Math.max(3, Math.round(h * (0.25 + 0.75 * level)))}px` }} />
    ))}
  </span>
);

/** The mark shown while dictated text goes to an online service. */
function Online() {
  const { t } = useT();
  return (
    <span className="hud__online">
      <Icon name="world" size={16} />
      {t("hud.online")}
    </span>
  );
}

/** The leading icon sits in a 28px round chip: grey for state, red for a failure. */
const Lead = ({ name, tone }: { name: IconName; tone?: "error" | "ok" }) => (
  <span className={tone ? `hud__chip hud__chip--${tone}` : "hud__chip"}>
    <Icon name={name} size={16} />
  </span>
);
const Hint = ({ children }: { children: ReactNode }) => <span className="hud__hint">{children}</span>;

function LanguageTag({ code }: { code: string }) {
  const { locale } = useT();
  return <span className="hud__lang">{new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code}</span>;
}

/** Hold mode ends on key release; its X (RV01/H1) cancels. A locked recording is ended by the key or the blue Done button. */
function Recording({ view }: { view: Extract<HudView, { kind: "recording" }> }) {
  const { t } = useT();
  const hint = view.locked ? t("hud.tapToFinish", { key: view.hotkey }) : t("hud.release");
  return (
    <>
      {view.locked ? <Lead name="lock" /> : <i className="hud__dot" />}
      <Bars level={view.level} />
      {view.language ? <LanguageTag code={view.language} /> : null}
      <span>{hint}</span>
      <Elapsed since={view.startedAt} />
      {view.online && <Online />}
      {!view.locked && (
        <button
          type="button"
          className="hud__x"
          aria-label={t("hud.cancel")}
          title={`${t("hud.cancel")}, ${view.cancel ?? "Esc"}`}
          onClick={() => dictation.hudAction("cancel-recording")}
          onPointerEnter={() => dictation.hudPointer(true)}
          onPointerLeave={() => dictation.hudPointer(false)}
        >
          <Icon name="x" size={16} />
        </button>
      )}
      {view.locked && (
        <button
          type="button"
          className="hud__act hud__act--primary"
          onClick={() => dictation.hudAction("finish-recording")}
          onPointerEnter={() => dictation.hudPointer(true)}
          onPointerLeave={() => dictation.hudPointer(false)}
        >
          {t("hud.done")}
        </button>
      )}
    </>
  );
}

/** One Copied state for every reason (clipboard, admin app, password field): the text is on the clipboard. */
function Copied() {
  const { t } = useT();
  return (
    <>
      <Lead name="copy" />
      <b>
        {t("hud.copied")} · {t("hud.pressPaste", { key: platformName() === "darwin" ? "Cmd" : "Ctrl" })}
      </b>
    </>
  );
}

const PastedLabel = () => {
  const { t } = useT();
  return (
    <>
      <Lead name="check" tone="ok" />
      <b>{t("hud.pasted")}</b>
    </>
  );
};

const Act = ({ action }: { action: { label: string; id: HudAction } }) => (
  <button type="button" className="hud__act" onClick={(e) => (e.stopPropagation(), dictation.hudAction(action.id))}>
    {action.label}
  </button>
);

function Failure({ view }: { view: Extract<HudView, { kind: "error" }> }) {
  return (
    <>
      <Lead name={view.icon} tone="error" />
      <b>{view.text}</b>
      {view.action && <Act action={view.action} />}
    </>
  );
}

function Transcribing({ view }: { view: Extract<HudView, { kind: "transcribing" }> }) {
  const { t } = useT();
  const { skip, sending } = view;
  if (sending)
    return (
      <>
        <Wave />
        <b>{t("tidy.hudSending", { service: sending.service })}</b>
        <button
          type="button"
          className="hud__x"
          aria-label={t("hud.cancel")}
          title={`${t("hud.cancel")}, ${sending.key ?? "Esc"}`}
          onClick={() => dictation.hudAction(sending.id)}
          onPointerEnter={() => dictation.hudPointer(true)}
          onPointerLeave={() => dictation.hudPointer(false)}
        >
          <Icon name="x" size={16} />
        </button>
      </>
    );
  const waiting = view.loading ? t("hud.loadingModel") : t("hud.transcribing");
  return (
    <>
      {skip || view.loading ? (
        <Spinner size={15} />
      ) : (
        <Wave />
      )}
      <b>{skip ? t("hud.tidying") : waiting}</b>
      {view.online && <Online />}
      {skip && <Act action={skip} />}
    </>
  );
}

function Content({ view }: { view: HudView }) {
  const { t } = useT();
  switch (view.kind) {
    case "ready":
      return (
        <>
          <Lead name="microphone" />
          <b>{t("hud.ready")}</b>
          <Hint>{view.hotkey}</Hint>
        </>
      );
    case "recording":
      return <Recording view={view} />;
    case "transcribing":
      return <Transcribing view={view} />;
    case "pasted":
      return <PastedLabel />;
    case "copied":
      return <Copied />;
    case "notice":
      return (
        <>
          <Lead name="info-circle" />
          <b className={view.action?.id === "undo-cancel" ? "hud__muted" : undefined}>{view.text}</b>
          {view.action && <Act action={view.action} />}
        </>
      );
    case "error":
      return <Failure view={view} />;
  }
}

/** One dark pill that states what dictation is doing. Only the error buttons and the skip button take clicks; a click anywhere else on a failure dismisses it. */
export function Pill({ view }: { view: HudView }) {
  const held = view.kind === "pasted" || view.kind === "copied"; // hovering keeps the pill up (RV06)
  return (
    <div
      className="hud"
      data-kind={view.kind}
      data-reduce-motion={view.reduceMotion ? "1" : undefined}
      dir={directionOf(resolveLocale(view.locale ?? "en", []))}
      role="status"
      onClick={() => view.kind === "error" && dictation.hudAction("dismiss")}
      {...(held && { onPointerEnter: () => dictation.hudPointer(true), onPointerLeave: () => dictation.hudPointer(false) })}
    >
      <Content view={view} />
    </div>
  );
}

/** The HUD window's page. The window cannot be activated, so the page never takes keyboard focus. */
export function HudPill() {
  const [view, setView] = useState<HudView | null>(null);
  useEffect(() => dictation.onHud(setView), []);
  return view ? (
    <LocaleProvider choice={view.locale ?? "en"}>
      <Pill view={view} />
    </LocaleProvider>
  ) : null;
}
