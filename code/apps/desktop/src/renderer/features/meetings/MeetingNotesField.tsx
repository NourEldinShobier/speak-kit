import { useId, useRef, useState } from "react";
import { MAX_TYPED_NOTES } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import type { NotesDraft } from "./notes-draft";
import { useNotesField } from "./useNotesDraft";

const STATUS = { empty: null, saving: "meet.page.saving", saved: "meet.page.saved", failed: "meet.page.notSaved" } as const;

/** "Your notes" of a meeting that is over. Grows with the text; says "Saved" only after an edit. */
export function MeetingNotesField({ draft }: { draft: NotesDraft }) {
  const { t } = useT();
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const [first] = useState(() => draft.text);
  const [edited, setEdited] = useState(false);
  const status = useNotesField(draft, field);
  const failed = status === "failed";
  const says = edited || failed ? STATUS[status] : null;
  return (
    <section className="mpage-notes">
      <header>
        <h2 id={label}>{t("meet.yourNotes")}</h2>
        {says ? <span data-failed={failed || undefined}>{t(says)}</span> : null}
        <span className="meet-sr" role="status">
          {failed ? t("meet.page.notSaved") : ""}
        </span>
      </header>
      <textarea
        ref={field}
        aria-labelledby={label}
        placeholder={t("meet.page.addNotes")}
        defaultValue={first}
        maxLength={MAX_TYPED_NOTES}
        dir="auto"
        // Before whatever is clicked next: Export, Recover or the way back.
        onBlur={() => draft.flush()}
        onChange={(e) => {
          setEdited(true);
          draft.type(e.target.value);
        }}
      />
    </section>
  );
}
