import { Button } from "@speakkit/ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useT } from "../../i18n";
import { RecordingTitle } from "./RecordingTitle";

/** Under 900, a title that needs two lines beside the actions gets the full width; the actions then stand beside the date. */
function useActionsDown(title: string) {
  const head = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = head.current!;
    let width = 0;
    const place = () => {
      delete el.dataset["down"];
      const h1 = el.querySelector("h1");
      if (h1 && h1.offsetHeight > 40 && matchMedia("(max-width: 899px)").matches) el.dataset["down"] = "";
    };
    const seen = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      place();
    });
    place();
    seen.observe(el);
    return () => seen.disconnect();
  }, [title]);
  return head;
}

/** Back, the title with its pencil, a line under it, and the actions. `id`: the library id, or that of an unfinished recording. */
export function MeetingHead({ id, title, sub, actions, onBack, onRenamed }: { id: string; title: string; sub: ReactNode; actions: ReactNode; onBack(): void; onRenamed(): void }) {
  const { t } = useT();
  const head = useActionsDown(title);
  return (
    <>
      <Button variant="ghost" size="sm" iconLeft="chevron-left" className="meet-rec__back" onClick={onBack}>
        {t("meet.back")}
      </Button>
      <header ref={head} className="mpage-head">
        <RecordingTitle id={id} title={title} onRenamed={onRenamed} />
        {sub}
        <div className="mpage-head__actions">{actions}</div>
      </header>
    </>
  );
}
