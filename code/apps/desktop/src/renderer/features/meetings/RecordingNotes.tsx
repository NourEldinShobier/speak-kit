import { useId, useLayoutEffect, useRef, useState } from "react";
import { MAX_TYPED_NOTES } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { focusLater } from "./focus";
import type { NotesDraft } from "./notes-draft";
import { useNotesField } from "./useNotesDraft";

const STATUS = { empty: null, saving: "meet.page.saving", saved: "meet.page.saved", failed: "meet.page.notSaved" } as const;

/** "Your notes" of the recording page. React never writes the field's value: saves, warnings and the clock cannot move the text or the cursor. */
export function RecordingNotes({ draft }: { draft: NotesDraft }) {
  const { t } = useT();
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const [first] = useState(() => draft.text);
  const status = useNotesField(draft, field);
  const says = STATUS[status];

  useLayoutEffect(() => {
    const el = field.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // The start dialog gives the focus back while it closes.
    focusLater(() => (document.activeElement === document.body || document.activeElement?.closest(".sk-title, .sk-side") ? el : null));
  }, [draft]);

  return (
    <section className="meet-rec__notes">
      <header>
        <h2 id={label}>{t("meet.yourNotes")}</h2>
        {says ? <span data-failed={status === "failed" || undefined}>{t(says)}</span> : null}
        <span className="meet-sr" role="status">
          {status === "failed" ? t("meet.page.notSaved") : ""}
        </span>
      </header>
      <textarea ref={field} aria-labelledby={label} placeholder={t("meet.rec.empty")} defaultValue={first} maxLength={MAX_TYPED_NOTES} dir="auto" onChange={(e) => draft.type(e.target.value)} />
    </section>
  );
}
