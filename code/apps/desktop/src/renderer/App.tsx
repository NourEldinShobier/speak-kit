import { lazy, Suspense, useEffect, useReducer, useRef, type Dispatch } from "react";
import type { AppState, Page, UiEvent } from "../shared/ipc";
import { directionOf } from "../shared/i18n";

import { Palette, runCommand } from "./features/palette";

import { SystemDialogHost } from "./features/system-dialogs";
import { FixKeyHost } from "./features/tidying";
import { requestMeeting, requestRecord } from "./features/meetings";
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
function PageView({ s, page, doc, dispatch }: { s: AppState; page: Page; doc: OpenDoc | null; dispatch: Dispatch<ShellAction> }) {
  const Body = PAGE_REGISTRY[page];
  return <Body s={s} dispatch={dispatch} doc={doc} />;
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
        // The Library header holds the button that opens the start dialog, so show the list itself.
        requestMeeting("");
        dispatch({ type: "go", page: "library" });
        dispatch({ type: "open-doc", doc: null });
        requestRecord();
      }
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

function Shell({ s }: { s: AppState }) {
  const player = usePreview(s.config.speed);
  const [st, dispatch] = useReducer(shellReducer, undefined, initDevShell);
  const { page } = currentLoc(st);
  useSaveLoc({ page });
  useShellEvents(dispatch, player.halt);
  const menu = useMenu(st.side, st.sheet, dispatch);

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
            onOpenMeeting={(id) => {
              requestMeeting(id);
              dispatch({ type: "go", page: "library" });
              dispatch({ type: "open-doc", doc: null });
            }}
          />
          <div className="sk-body">
            <Sidebar
              s={s}
              rail={menu.mode === "rail"}
              page={page}
              go={(p) => {
                if (p === "library") requestMeeting("");
                dispatch({ type: "go", page: p });
                menu.close(); // also when the chosen page is already open
              }}
              onOpenExport={(jobId) => dispatch({ type: "export", open: { text: "", jobId } })}
            />
            {menu.mode === "sheet" && <div className="sk-side__backdrop" onClick={menu.close} />}
            <main className="sk-main" inert={menu.mode === "sheet"}>
              <PageView s={s} page={page} doc={st.doc} dispatch={dispatch} />
            </main>
          </div>
          <Overlays s={s} st={st} dispatch={dispatch} player={player} />
          <UpdatingCard s={s} />
        </div>
      </PreviewCtx.Provider>
    </LocaleProvider>
  );
}
