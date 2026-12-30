import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Icon, Spinner, type IconName } from "@speakkit/ui";
import type { HudAction, HudView } from "../../../shared/dictation/contract";
import { directionOf, resolveLocale } from "../../../shared/i18n";
import "../../../shared/i18n/packs/main";
import "../../../shared/i18n/packs/tidying";
import { LocaleProvider, useT } from "../../i18n";
import { dictation, platformName } from "./api";
import "./hud.css";

type View<K extends HudView["kind"]> = Extract<HudView, { kind: K }>;

// Heights of the level bars at full volume; each bar follows the microphone level but never collapses entirely.
const BARS = [6, 10, 16, 24, 18, 12, 22, 16, 10, 14, 8];
// The long waveform repeats them; bars that do not fit wrap out of sight.
const WAVE_BARS = 48;
const TEACH_MS = 4000;
const WIDTH_MS = 160;
/** After the width animation, with room for the page to notice what is under the pointer. */
const SETTLED_MS = WIDTH_MS + 100;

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

/** True for a few seconds after `key` first appears. A null key, or one that has had its turn, is false. */
function useTeach(key: string | null) {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const t = setTimeout(() => setDone(key), TEACH_MS);
    return () => clearTimeout(t);
  }, [key]);
  return key !== null && done !== key;
}

/** Shrinks a wrapped message to its longest line, so no dead space is left before the button or the end. */
function useFit(dep: string) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      // The pill's width animation would be measured as the room the words have.
      el.closest(".hud")
        ?.getAnimations?.()
        .forEach((a) => a.cancel());
      el.style.inlineSize = "";
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = [...range.getClientRects()];
      if (lines.length) el.style.inlineSize = `${Math.ceil(Math.max(...lines.map((r) => r.right)) - Math.min(...lines.map((r) => r.left)))}px`;
    };
    fit();
    // Only for a font that is still on its way: otherwise this would end the width animation of every message.
    if (document.fonts?.status === "loading") void document.fonts.ready.then(fit);
  }, [dep]);
  return ref;
}

const hover = { onPointerEnter: () => dictation.hudPointer(true), onPointerLeave: () => dictation.hudPointer(false) };

/** The leading state circle: never clickable. */
const Lead = ({ name, tone }: { name: IconName; tone?: "live" | "ok" | "error" }) => (
  <span className={tone ? `hud__lead hud__lead--${tone}` : "hud__lead"}>
    <Icon name={name} size={18} />
  </span>
);

/** Cancelled: a slashed circle, because an X reads as a close button (and is the cancel button while recording). */
const Slashed = () => (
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
function Online() {
  const { t } = useT();
  return (
    <span className="hud__fact hud__online">
      <Globe />
      <span>{t("hud.online")}</span>
    </span>
  );
}

const Title = ({ title, caption }: { title: string; caption?: string | undefined }) => (
  <span className="hud__text">
    <span className="hud__title">{title}</span>
    {caption && <span className="hud__caption">{caption}</span>}
  </span>
);

const Act = ({ action }: { action: { label: string; id: HudAction } }) => (
  <button type="button" className="hud__btn" onClick={(e) => (e.stopPropagation(), dictation.hudAction(action.id))}>
    {action.label}
  </button>
);

function Cancel({ id, keyName }: { id: HudAction; keyName: string | undefined }) {
  const { t } = useT();
  return (
    <button type="button" className="hud__btn hud__btn--icon" aria-label={t("hud.cancel")} title={`${t("hud.cancel")}, ${keyName ?? "Esc"}`} onClick={() => dictation.hudAction(id)}>
      <Icon name="x" size={16} />
    </button>
  );
}

const barStyle = (height: number, level: number) => ({ blockSize: `${Math.max(4, Math.round(height * (0.25 + 0.75 * level)))}px` });

/** The instruction and the long waveform share one cell, so the pill keeps its width when one replaces the other. */
function Stage({ view, teach }: { view: View<"recording">; teach: boolean }) {
  const { t } = useT();
  return (
    <span className="hud__stage">
      {/* Faded with opacity, not visibility: screen readers keep the instruction. */}
      <span className="hud__how" data-off={!teach || undefined}>
        <span className="hud__bars" aria-hidden="true">
          {BARS.map((h, i) => (
            <i key={i} style={barStyle(h, view.level)} />
          ))}
        </span>
        <span className="hud__title">{view.locked ? t("hud.tapToFinish", { key: view.hotkey }) : t("hud.release")}</span>
      </span>
      <span className="hud__live" data-off={teach || undefined}>
        <span className="hud__wave" aria-hidden="true">
          {Array.from({ length: WAVE_BARS }, (_, i) => (
            <b key={i}>
              <i style={barStyle(BARS[i % BARS.length]!, view.level)} />
            </b>
          ))}
        </span>
        <Elapsed since={view.startedAt} />
      </span>
    </span>
  );
}

/** Hold mode ends on key release; its X (RV01/H1) cancels. A locked recording is ended by the key or the blue Done button. */
function Recording({ view, teach }: { view: View<"recording">; teach: boolean }) {
  const { t, locale } = useT();
  return (
    <>
      <Lead name="microphone" tone="live" />
      <Stage view={view} teach={teach} />
      {(view.language || view.online) && (
        <span className="hud__caption">
          {view.language && <span className="hud__fact hud__lang">{new Intl.DisplayNames([locale], { type: "language" }).of(view.language) ?? view.language}</span>}
          {view.online && <Online />}
        </span>
      )}
      {view.locked ? (
        <button type="button" className="hud__btn hud__btn--primary" onClick={() => dictation.hudAction("finish-recording")}>
          {t("hud.done")}
        </button>
      ) : (
        <Cancel id="cancel-recording" keyName={view.cancel} />
      )}
    </>
  );
}

function Working({ view }: { view: View<"transcribing"> }) {
  const { t } = useT();
  const { skip, sending } = view;
  const waiting = view.loading ? t("hud.loadingModel") : t("hud.transcribing");
  const title = sending ? t("tidy.hudSending", { service: sending.service }) : skip ? t("hud.tidying") : waiting;
  return (
    <>
      <span className="hud__lead">
        <Spinner size={18} />
      </span>
      <span className="hud__line">
        <span className="hud__title">{title}</span>
        {/* "Sending to {service}" already says where the text goes. */}
        {view.online && !sending && <Online />}
      </span>
      {sending && <Cancel id={sending.id} keyName={sending.key} />}
      {skip && <Act action={skip} />}
    </>
  );
}

function MessageLead({ view }: { view: View<"notice"> | View<"error"> }) {
  if (view.kind === "error") return <Lead name={view.icon} tone="error" />;
  if (view.icon === "cancelled") return <Slashed />;
  if (view.icon === "microphone") return <Lead name="microphone" tone="live" />;
  return <Lead name={view.icon === "no-speech" ? "microphone-off" : "info-circle"} />;
}

/** A notice or a failure: one sentence that may wrap, or a title over its next step. */
function Message({ view }: { view: View<"notice"> | View<"error"> }) {
  const ref = useFit(view.text);
  return (
    <>
      <MessageLead view={view} />
      {view.detail ? (
        <Title title={view.text} caption={view.detail} />
      ) : (
        <span className="hud__text">
          <span key={view.text} ref={ref} className="hud__title hud__title--wrap">
            {view.text}
          </span>
        </span>
      )}
      {view.action && <Act action={view.action} />}
    </>
  );
}

function Content({ view, teach }: { view: HudView; teach: boolean }) {
  const { t } = useT();
  switch (view.kind) {
    case "ready":
      return (
        <>
          <Lead name="microphone" />
          <span className="hud__line">
            <span className="hud__title">{t("hud.ready")}</span>
            <bdi className="hud__key">{view.hotkey}</bdi>
          </span>
        </>
      );
    case "recording":
      return <Recording view={view} teach={teach} />;
    case "transcribing":
      return <Working view={view} />;
    case "pasted":
      return (
        <>
          <Lead name="check" tone="ok" />
          <Title title={t("hud.pasted")} />
        </>
      );
    case "copied":
      // One Copied state for every reason (clipboard, admin app, password field): the text is on the clipboard.
      return (
        <>
          <Lead name="copy" />
          <Title title={t("hud.pressPaste", { key: platformName() === "darwin" ? "Cmd" : "Ctrl" })} caption={t("hud.copied")} />
        </>
      );
    case "notice":
    case "error":
      return <Message view={view} />;
  }
}

/**
 * Says whether the pointer is on the pill once a new shape has settled: a shape can appear under a resting pointer, or shrink away from it, with no enter
 * or leave. It hit-tests the last known position, because :hover stays on a pill that moved away until the pointer moves.
 */
function usePointerAfter(ref: RefObject<HTMLDivElement | null>, shape: string) {
  const at = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => void (at.current = { x: e.clientX, y: e.clientY });
    const gone = () => void (at.current = null);
    const page = document.documentElement;
    document.addEventListener("pointermove", move);
    page.addEventListener("pointerleave", gone);
    return () => {
      document.removeEventListener("pointermove", move);
      page.removeEventListener("pointerleave", gone);
    };
  }, []);
  useEffect(() => {
    const settled = setTimeout(() => {
      const p = at.current;
      dictation.hudPointer(!!p && !!ref.current?.contains(document.elementFromPoint(p.x, p.y)));
    }, SETTLED_MS);
    return () => clearTimeout(settled);
  }, [ref, shape]);
}

/** The window is fixed, so only the pill's own width animates between states. */
function useWidthChange(view: HudView) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  // Everything that can change the width. Not the level: that would restart the animation many times a second.
  const shape = [
    view.kind,
    view.locale,
    view.kind === "recording" && view.locked,
    (view.kind === "recording" || view.kind === "transcribing") && view.online,
    view.kind === "recording" && view.language,
    (view.kind === "notice" || view.kind === "error") && [view.text, view.detail, view.action?.label],
    view.kind === "transcribing" && [view.skip?.label, view.sending?.service, view.loading],
  ].join("|");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.getAnimations?.().forEach((a) => a.cancel());
    const width = el.offsetWidth;
    const still = view.reduceMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (last.current && last.current !== width && !still)
      el.animate?.(
        [
          { inlineSize: `${last.current}px`, overflow: "clip" },
          { inlineSize: `${width}px`, overflow: "clip" },
        ],
        { duration: WIDTH_MS, easing: "ease-out" },
      );
    last.current = width;
  }, [shape, view.reduceMotion]);
  usePointerAfter(ref, shape);
  return ref;
}

/**
 * One pill that states what dictation is doing. It always reports the pointer (main acts on it only for views that take the mouse, see mouseMode);
 * hovering keeps a Pasted or Copied pill up (RV06), and a click on a failure outside its button dismisses it.
 */
export function Pill({ view }: { view: HudView }) {
  const ref = useWidthChange(view);
  // Held here, not in the recording: a notice in the middle of a take does not start the instruction over. Locking does.
  const teach = useTeach(view.kind === "recording" ? `${view.startedAt}-${view.locked}` : null);
  return (
    <div
      ref={ref}
      className="hud"
      data-kind={view.kind}
      data-reduce-motion={view.reduceMotion ? "1" : undefined}
      dir={directionOf(resolveLocale(view.locale ?? "en", []))}
      role="status"
      onClick={() => view.kind === "error" && dictation.hudAction("dismiss")}
      {...hover}
    >
      <Content view={view} teach={teach} />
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
