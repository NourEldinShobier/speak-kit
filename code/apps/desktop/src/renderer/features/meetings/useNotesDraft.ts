import { useEffect, useLayoutEffect, useSyncExternalStore, type RefObject } from "react";
import { meetings } from "./api";
import { type NotesDraft, notesSaved, type NotesStatus } from "./notes-draft";

/** Ties a notes field to its draft. The field keeps its own value: only notes that load late are put in front of what was typed. */
export function useNotesField(draft: NotesDraft, field: RefObject<HTMLTextAreaElement | null>): NotesStatus {
  useLayoutEffect(
    () =>
      draft.onLoaded((before) => {
        const el = field.current;
        if (!el) return;
        const { selectionStart, selectionEnd } = el;
        el.value = draft.text;
        el.setSelectionRange(before.length + selectionStart, before.length + selectionEnd);
      }),
    [draft, field],
  );
  useEffect(() => {
    draft.hold();
    const save = () => draft.flush();
    // Closing the window does not unmount the page.
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      draft.release();
    };
  }, [draft]);
  return useSyncExternalStore(draft.subscribe, () => draft.status);
}

/** Once in the app: answers main when it is about to quit and asks for what was typed. */
export function useSaveNotesOnQuit(): void {
  // Without the bridge: a component test.
  useEffect(() => window.speakkitMeetings?.onFlush?.(() => void notesSaved().then(() => meetings().flushed())), []);
}

/** For questions that say whether notes are deleted too. */
export const useDraftHasNotes = (draft: NotesDraft): boolean => useSyncExternalStore(draft.subscribe, () => !!draft.text.trim());
