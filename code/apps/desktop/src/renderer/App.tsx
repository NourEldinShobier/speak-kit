import { lazy, Suspense, useEffect, useReducer, useRef, type Dispatch } from "react";
import type { AppState, Page, UiEvent } from "../shared/ipc";
import { directionOf } from "../shared/i18n";

import { Palette, runCommand } from "./features/palette";

import { SystemDialogHost } from "./features/system-dialogs";
import { FixKeyHost } from "./features/tidying";
import { checkMovedMeetings, RECORDING_VIEW, requestRecord, setViewing, useSaveNotesOnQuit } from "./features/meetings";
import { Sidebar } from "./Sidebar";
import { TitleBar } from "./TitleBar";
import { UpdatingCard } from "./UpdateCard";
import { StartupState } from "./features/wizard/StartupState";
import { initDevShell, useSaveLoc } from "./dev-loc";
import { LocaleProvider, useT } from "./i18n";
import { useMenu } from "./menu";
import { PAGE_REGISTRY } from "./page-registry";
import { PreviewCtx } from "./pages";
import { currentLoc, navigate, shellReducer, type OpenDoc, type ShellAction, type ShellState } from "./shell-model";
import { api, useAppState, usePreview, useVisible } from "./ui";
import { setPlatform } from "../shared/platform";

const QuitDialog = lazy(() => import("./QuitDialog").then((m) => ({ default: m.QuitDialog })));
const Wizard = lazy(() => import("./features/wizard/Wizard").then((m) => ({ default: m.Wizard })));
const ExportDialog = lazy(() => import("./features/export/ExportDialog").then((m) => ({ default: m.ExportDialog })));

export function App() {
  const s = useAppState();
  useVisible();
  useSaveNotesOnQuit();
  useEffect(() => {
    if (s?.platform) {
      document.documentElement.dataset.platform = s.platform;
      setPlatform(s.platform);
    }
    document.documentElement.dataset.reduceMotion = s?.config.reduceMotion ? "1" : "0";
  }, [s?.platform]);
  return (
    <div className="lm" style={{ height: "100%" }}>
      {!s && <StartupState />}
      {s && (s.config.setupDone ? <Shell s={s} /> : <Suspense fallback={<StartupState />}><Wizard s={s} /></Suspense>)}
    </div>
  );
}

/** The page for the current location, looked up in the page registries. */
function PageView({ s, page, view, doc, dispatch }: { s: AppState; page: Page; view: string | undefined; doc: OpenDoc | null; dispatch: Dispatch<ShellAction> }) {
  const Body = PAGE_REGISTRY[page];
  return <Body s={s} dispatch={dispatch} doc={doc} view={view} />;
}

function useShellEvents(dispatch: Dispatch<ShellAction>, halt: () => void) {
  const haltRef = useRef(halt);
  haltRef.current = halt;
  useEffect(() => {
    const off = api.onUi((e: UiEvent) => {
      if (e.type === "nav") navigate(dispatch, e);
      else if (e.type === "confirm-quit") dispatch({ type: "quit", open: true, recording: !!e.recording });
      else if (e.type === "export") dispatch({ type: "export", open: { text: e.text ?? "" } });
      else if (e.type === "pause") haltRef.current();
      else if (e.type === "record-meeting") {
        // The Meetings page opens the start dialog, over its list.
        dispatch({ type: "go", page: "meetings" });
        requestRecord();
      } else if (e.type === "open-meeting") dispatch({ type: "go", page: "meetings", view: e.recording ? RECORDING_VIEW : e.id });
    });
    void api.uiReady();
    return off;
  }, [dispatch]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dispatch({ type: "toggle-palette" });
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [dispatch]);
  // Back and Forward from the keyboard and the mouse's side buttons; not while a dialog is up.
  useEffect(() => {
    const step = (e: Event, type: "back" | "forward") => {
      e.preventDefault();
      if (!document.querySelector("[aria-modal=true]")) dispatch({ type });
    };
    const key = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) step(e, e.key === "ArrowLeft" ? "back" : "forward");
    };
    const button = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) step(e, e.button === 3 ? "back" : "forward");
    };
    window.addEventListener("keydown", key);
    window.addEventListener("mouseup", button);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mouseup", button);
    };
  }, [dispatch]);
}

function Overlays({ s, st, dispatch, player }: { s: AppState; st: ShellState; dispatch: Dispatch<ShellAction>; player: ReturnType<typeof usePreview> }) {
  return (
    <>
      <FixKeyHost />
      {st.palette && (
        <Suspense fallback={null}>
          <Palette onRun={(c) => runCommand(c, { dispatch, preview: (v, t) => void player.toggle(v, t) })} onClose={() => dispatch({ type: "palette", open: false })} />
        </Suspense>
      )}
      {st.exporting && (<Suspense fallback={null}><ExportDialog s={s} open={st.exporting} onClose={() => dispatch({ type: "export", open: null })} /></Suspense>)}
      <SystemDialogHost s={s} onOpenVoices={() => dispatch({ type: "go", page: "voices" })} onOpenStorage={() => dispatch({ type: "go", page: "privacy" })} />
      {st.quit && (<Suspense fallback={null}><QuitDialog s={s} open={st.quit} recording={st.quitRecording} playing={!!player.playing} onClose={() => dispatch({ type: "quit", open: false })} /></Suspense>)}
    </>
  );
}

function DocumentLanguage() {
  const { locale } = useT();
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = directionOf(locale);
  }, [locale]);
  return null;
}

/** Tells the main process what is on screen, and checks once for meetings that were moved. */
function useViewingReport(sheet: boolean, page: string, view: string | undefined) {
  useEffect(() => {
    const onPage = page === "meetings" ? (view ?? "list") : null;
    setViewing(sheet ? "sheet" : onPage);
  }, [sheet, page, view]);
  useEffect(() => void checkMovedMeetings(), []);
}

function Shell({ s }: { s: AppState }) {
  const player = usePreview(s.config.speed);
  const [st, dispatch] = useReducer(shellReducer, undefined, initDevShell);
  const { page, view, doc = null } = currentLoc(st);
  useSaveLoc({ page });
  useShellEvents(dispatch, player.halt);
  const menu = useMenu(st.side, st.sheet, dispatch);
  useViewingReport(menu.mode === "sheet", page, view);

  return (
    <LocaleProvider choice={s.config.language}>
      <PreviewCtx.Provider value={player}>
        <DocumentLanguage />
        <div className="sk-app" data-menu={menu.mode}>
          <TitleBar
            s={s}
            canBack={st.at > 0}
            canFwd={st.at < st.hist.length - 1}
            onBack={() => dispatch({ type: "back" })}
            onFwd={() => dispatch({ type: "forward" })}
            menuOpen={menu.mode !== "rail"}
            onToggleSide={menu.toggle}
            onSearch={() => dispatch({ type: "palette", open: true })}
            onRecordingPage={page === "meetings" && view === RECORDING_VIEW}
            onGeneralPage={page === "general"}
            onOpenMeeting={(id) => dispatch({ type: "go", page: "meetings", view: id })}
            onOpenRecording={() => dispatch({ type: "go", page: "meetings", view: RECORDING_VIEW })}
          />
          <div className="sk-body">
            <Sidebar
              s={s}
              rail={menu.mode === "rail"}
              page={page}
              go={(p) => {
                dispatch({ type: "go", page: p });
                menu.close(); // also when the chosen page is already open
              }}
              onOpenExport={(jobId) => dispatch({ type: "export", open: { text: "", jobId } })}
            />
            {menu.mode === "sheet" && <div className="sk-side__backdrop" onClick={menu.close} />}
            <main className="sk-main" inert={menu.mode === "sheet"}>
              <PageView s={s} page={page} view={view} doc={doc} dispatch={dispatch} />
            </main>
          </div>
          <Overlays s={s} st={st} dispatch={dispatch} player={player} />
          <UpdatingCard s={s} />
        </div>
      </PreviewCtx.Provider>
    </LocaleProvider>
  );
}
