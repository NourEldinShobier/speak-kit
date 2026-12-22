import { useEffect, useMemo, useReducer, useState } from "react";
import { Icon, Toast } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import type { DocMeta } from "../../../shared/library/contract";
import { useT } from "../../i18n";
import { MeetingView, requestMeeting, useRequestedMeeting, useUnfinished } from "../meetings";
import { library } from "./api";
import type { RowActions } from "./DocRow";
import { RenameDialog } from "./ItemDialogs";
import { LibraryBody } from "./LibraryBody";
import { LibraryFilters } from "./LibraryFilters";
import { LibraryHead, ProblemsBanner } from "./LibraryHead";
import { PasteDialog } from "./PasteDialog";
import { UrlDialog } from "./UrlDialog";
import { FILTERS_FROM, matchMeetings } from "./model";
import { bodyKind, initLibraryUi, libraryReducer, libraryView, type LibraryAction, type LibraryUi } from "./page-model";
import { saveTextFile, withText } from "./textActions";
import { useDocs, useSearch } from "./useLibrary";
import { useLibraryActions } from "./useLibraryActions";
import { useMeetingList } from "./useMeetingList";
import "./library.css";

type Actions = ReturnType<typeof useLibraryActions>;

interface DialogsProps {
  ui: LibraryUi;
  s: AppState;
  actions: Actions;
  dispatch: (a: LibraryAction) => void;
}

function Dialogs({ ui, s, actions, dispatch }: DialogsProps) {
  const d = ui.dialog;
  const renaming = d?.kind === "rename" ? d.doc : null;
  return (
    <>
      <PasteDialog open={d?.kind === "paste"} speed={s.config.speed} onClose={actions.close} onAdded={(x, p) => void actions.addedPasted(x, p)} />
      <UrlDialog open={d?.kind === "url"} onClose={actions.close} onAdded={actions.addedUrl} onPasteInstead={() => dispatch({ type: "dialog", dialog: { kind: "paste" } })} />
      <RenameDialog key={`r${renaming?.id ?? ""}`} doc={renaming} onClose={actions.close} onDone={actions.changed} />
    </>
  );
}

export interface LibraryPageProps {
  s: AppState;
  onOpen(id: string, autoplay: boolean): void;
  /** "Save as audio": the app's export dialog. */
  onExport?(text: string, name: string): void;
  /** Goes to where the speech model is downloaded. */
  onDownloadModel?(): void;
}

export function LibraryPage({ s, onOpen, onExport = () => {}, onDownloadModel = () => {} }: LibraryPageProps) {
  const { docs, now, refresh } = useDocs();
  const [ui, dispatch] = useReducer(libraryReducer, undefined, initLibraryUi);
  const hits = useSearch(ui.query, docs);
  const actions = useLibraryActions({ dispatch, refresh, onOpen });
  const meetings = useMeetingList();
  const unfinished = useUnfinished();
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const requested = useRequestedMeeting();
  useEffect(() => {
    if (requested === null) return;
    setMeetingId(requested || null);
    requestMeeting(null);
  }, [requested]);
  const speed = s.config.speed;
  const view = useMemo(() => libraryView(docs, { query: ui.query, filter: ui.filter, sort: ui.sort, hits, speed }), [docs, ui.query, ui.filter, ui.sort, hits, speed]);
  const { toast } = ui;
  const { t } = useT();
  if (meetingId) return <MeetingView key={meetingId} id={meetingId} onBack={() => setMeetingId(null)} />;

  const count = view.all.length + meetings.length + unfinished.list.length;
  const shownMeetings = matchMeetings(meetings, ui.filter, ui.query);
  const recoverable = !ui.query && ["all", "meetings", "unfinished"].includes(ui.filter) ? unfinished.list : [];
  const kind = bodyKind(docs !== null, { total: count, visible: view.visible.length + shownMeetings.length + recoverable.length }, !!ui.query);
  const actionsFor = (d: DocMeta): RowActions => ({
    onOpen: () => actions.open(d, false),
    onPlay: () => actions.open(d),
    onCopy: () => void withText(d.id, (text) => navigator.clipboard.writeText(text).then(() => actions.say(t("lib.copied")))),
    onRename: () => dispatch({ type: "dialog", dialog: { kind: "rename", doc: d } }),
    onSaveAudio: () => void withText(d.id, (text) => onExport(text, d.title)),
    onExportText: () => void withText(d.id, (text) => saveTextFile(d.title, text)),
    onFinished: () => void library.setFinished(d.id, !d.finished).then(refresh),
    onReveal: () => void library.showInFolder(d.id),
    onDelete: () => void actions.remove(d),
  });

  return (
    <div className="lib-wrap" {...actions.dragProps}>
      <div className="lib" data-testid="library">
        <LibraryHead count={docs === null ? null : count} dispatch={dispatch} pickFiles={actions.pickFiles} onDownloadModel={onDownloadModel} />
        <ProblemsBanner problems={ui.problems} dispatch={dispatch} />
        {count >= FILTERS_FROM && <LibraryFilters ui={ui} dispatch={dispatch} />}
        <LibraryBody
          kind={kind}
          ui={ui}
          dispatch={dispatch}
          pickFiles={actions.pickFiles}
          list={{ docs: view.visible, meetings: shownMeetings, unfinished: { list: recoverable, reload: unfinished.reload }, sort: ui.sort, speed, now, query: ui.query, hits, actionsFor, openMeeting: setMeetingId }}
        />
      </div>
      {ui.dragging > 0 && (
        <div className="lib-drop" data-testid="drop-overlay" aria-live="polite">
          <Icon name="upload" size={32} />
          <strong>{t("lib.drop")}</strong>
          <span>{t("lib.dropTypes")}</span>
        </div>
      )}
      <Dialogs ui={ui} s={s} actions={actions} dispatch={dispatch} />
      {toast && (
        <div className="lm-toast-slot">
          <Toast tone="success" {...(toast.title ? { title: toast.title } : {})} onClose={() => dispatch({ type: "toast", toast: null })} closeLabel={t("lib.dismiss")} action={toast.undo ? { label: t("lib.undo"), onClick: () => void actions.undo(toast.undo!) } : undefined}>
            {toast.text}
          </Toast>
        </div>
      )}
    </div>
  );
}
