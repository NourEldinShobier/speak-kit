import { Icon } from "@speakkit/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { meetings, timeLabel } from "./api";
import { flushNotes } from "./notes-draft";
import { RecordingToasts } from "./RecordingToasts";
import type { Recording } from "./RecordingStrip";
import { useMeeting, useWarnings } from "./useMeeting";
import { WARNING_TEXT, type Warning } from "./warnings";
import "./meeting-recording.css";

const LINE_MS = 8000;

/** Each new warning opens the line under the chip once, for 8 s. One that came up while the recording page was open has been seen there. */
function useWarningLine(newest: Warning | undefined, hidden: boolean): boolean {
  const [open, setOpen] = useState(false);
  const last = useRef(0);
  const n = newest?.n ?? 0;
  useEffect(() => {
    if (n <= last.current) return;
    last.current = n;
    if (hidden) return;
    setOpen(true);
    const timer = setTimeout(() => setOpen(false), LINE_MS);
    return () => {
      clearTimeout(timer);
      setOpen(false);
    };
  }, [n, hidden]);
  return open;
}

/** Gives the chip its room in the title bar: the search keeps 6 px clear of it in every language. Where the search would have to move or shrink, the word "Recording" goes first. */
function fit(el: HTMLElement, app: HTMLElement): void {
  const search = app.querySelector<HTMLElement>(".sk-search");
  // 4 px to the bell and 6 to the search, less the 16 that shell.css already keeps free (8 before the bell, 8 after it).
  const place = (room: number) => (app.style.setProperty("--rec-w", `${Math.max(0, room)}px`), `${search?.offsetLeft} ${search?.offsetWidth}`);
  el.removeAttribute("data-tight");
  const alone = place(0);
  if (place(Math.ceil(el.offsetWidth) - 6) === alone) return;
  el.setAttribute("data-tight", "");
  place(Math.ceil(el.offsetWidth) - 6);
}

function useRoom() {
  const chip = useRef<HTMLDivElement>(null);
  const measure = () => {
    const app = chip.current?.closest<HTMLElement>(".sk-app");
    if (app) fit(chip.current!, app);
  };
  // After every render: the time gets longer, the language or a warning changes the width.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const app = chip.current!.closest<HTMLElement>(".sk-app");
    if (!app) return;
    // The window and the page area: the second one also changes when the sidebar hides.
    const watch = new ResizeObserver(measure);
    for (const el of [app, app.querySelector(".sk-main")]) if (el) watch.observe(el);
    return () => {
      watch.disconnect();
      app.style.removeProperty("--rec-w");
    };
  }, []);
  return chip;
}

function Chip({ s, warning, line, onOpen }: { s: Recording; warning: Warning | undefined; line: boolean; onOpen(): void }) {
  const { t } = useT();
  const time = timeLabel(s.elapsedMs);
  const stop = () => {
    flushNotes();
    void meetings().stop();
  };
  return (
    <div ref={useRoom()} className={`meet-chip${warning ? " meet-chip--warn" : ""}`}>
      <button type="button" className="meet-chip__main" aria-label={t("meet.rec.chip", { time })} title={s.title} onClick={onOpen}>
        <span className="meet-dot" />
        {warning ? <Icon name="alert-triangle" size={16} /> : <span className="meet-chip__word">{t("meet.rec.word")}</span>}
        <span className="meet-chip__time">{time}</span>
      </button>
      <button type="button" className="meet-chip__stop" onClick={stop}>
        {t("meet.stop")}
      </button>
      {warning && line ? (
        <p className="meet-chip__warning" role="status">
          <Icon name="alert-triangle" size={16} />
          {t(WARNING_TEXT[warning.kind])}
        </p>
      ) : null}
    </div>
  );
}

/** The title bar's recording chip, with the meeting toasts. Mount it once; it renders nothing while idle. `hidden`: the recording page is open and shows it all. */
export function RecordingChip({ hidden = false, onOpenMeeting, onOpenRecording }: { hidden?: boolean; onOpenMeeting(id: string): void; onOpenRecording(): void }) {
  const s = useMeeting();
  const warning = useWarnings()[0];
  const line = useWarningLine(warning, hidden);
  return (
    <>
      {s.state === "recording" && !hidden ? <Chip s={s} warning={warning} line={line} onOpen={onOpenRecording} /> : null}
      <RecordingToasts state={s} onOpenMeeting={onOpenMeeting} />
    </>
  );
}
