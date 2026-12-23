/**
 * Page registry: ONE line per route id. To mount a feature page, build it under renderer/features/<name>/ (public interface in index.ts)
 * and add its line below. Nothing else in the shell changes. The App pages and General sit in SettingsFrame.
 */
import { requestDictationTab } from "./dictation-tab";
import { lazy, Suspense, useCallback, type ComponentType, type Dispatch } from "react";
import type { AppState, Page as PageId } from "../shared/ipc";
import { LibraryPage } from "./features/library";
import { loadMeetingsPage } from "./features/meetings";
import { Reader } from "./features/reader";
import { AboutContent, BrowserPage, GeneralPage, PrivacyPage, SettingsFrame, ShortcutsPage } from "./features/settings";
import "./settings.css";
import type { MenuPage } from "./routes";
import type { OpenDoc, ShellAction } from "./shell-model";

export interface PageProps {
  s: AppState;
  dispatch: Dispatch<ShellAction>;
  /** The reading open in the library, if any. */
  doc: OpenDoc | null;
  /** The meeting or recording open on the Meetings page, if any. */
  view?: string | undefined;
}

// Dictation's pages, styles and code load as a chunk on first use, so the shell paints without them.
const DictationPage = lazy(() => import("./features/dictation").then((m) => ({ default: m.DictationPage })));
// Voices (with its Voice chat tab) is not the landing page, so it stays out of the first paint too. Two lazy entries, so going from one route to the other remounts on the right tab.
const VoicesPage = lazy(() => import("./features/voice-chat").then((m) => ({ default: m.VoiceChatPage })));
const VoiceChatPage = lazy(() => import("./features/voice-chat").then((m) => ({ default: m.VoiceChatPage })));
// History holds the dictation history and the transcripts; it is rarely opened too.
const HistoryPage = lazy(() => import("./features/transcripts").then((m) => ({ default: m.HistoryRoute })));
const VocabularyPage = lazy(() => import("./features/vocabulary").then((m) => ({ default: m.VocabularyPage })));
const HomePage = lazy(() => import("./features/home").then((m) => ({ default: m.HomePage })));
const MeetingsPage = lazy(() => loadMeetingsPage().then((m) => ({ default: m.MeetingsPage })));
const later = (node: React.ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

function HomeRoute({ s, dispatch }: PageProps) {
  const go = (page: PageId) => dispatch({ type: "go", page });
  return later(
    <HomePage
      s={s}
      // Go first: changing page closes any open reading.
      onContinue={(id) => {
        go("library");
        dispatch({ type: "open-doc", doc: { id, autoplay: true } });
      }}
      onAdd={() => go("library")}
      onConnect={() => go("browser")}
      onTry={() => go("dictation")}
      onHistory={() => go("history")}
    />,
  );
}

const framed = (s: AppState, page: PageId, node: React.ReactNode) => (
  <SettingsFrame s={s} page={page}>
    {later(node)}
  </SettingsFrame>
);

/** The library list and the reader share one route: opening a reading swaps the list for the reader. */
function LibraryRoute({ s, dispatch, doc }: PageProps) {
  return doc ? (
    <Reader
      key={doc.id}
      s={s}
      id={doc.id}
      autoplay={doc.autoplay}
      onBack={() => dispatch({ type: "open-doc", doc: null })}
      onExport={(text, name) => dispatch({ type: "export", open: { text, name } })}
    />
  ) : (
    <LibraryPage
      s={s}
      onOpen={(id, autoplay) => dispatch({ type: "open-doc", doc: { id, autoplay } })}
      onExport={(text, name) => dispatch({ type: "export", open: { text, name } })}
      onOpenMeetings={() => dispatch({ type: "go", page: "meetings" })}
    />
  );
}

/** The list, the running recording and one meeting share one route; `view` says which. */
function MeetingsRoute({ dispatch, view }: PageProps) {
  const go = useCallback((v?: string) => dispatch({ type: "go", page: "meetings", view: v }), [dispatch]);
  return later(
    <MeetingsPage
      view={view}
      go={go}
      swap={(from, to) => dispatch({ type: "swap-view", from, to })}
      onDownloadModel={() => {
        requestDictationTab("models");
        dispatch({ type: "go", page: "dictation" });
      }}
    />,
  );
}

export const PAGE_REGISTRY: Record<MenuPage, ComponentType<PageProps>> = {
  home: HomeRoute,
  meetings: MeetingsRoute,
  library: LibraryRoute,
  shortcuts: ({ s }) => framed(s, "shortcuts", <ShortcutsPage s={s} />),
  browser: ({ s }) => framed(s, "browser", <BrowserPage s={s} />),
  privacy: ({ s, dispatch }) => framed(s, "privacy", <PrivacyPage s={s} onOpenMeetings={() => dispatch({ type: "go", page: "meetings" })} />),
  general: ({ s }) =>
    framed(
      s,
      "general",
      <GeneralPage s={s}>
        <AboutContent s={s} />
      </GeneralPage>,
    ),
  voices: ({ s }) => later(<VoicesPage s={s} initial="voices" />),
  "voice-chat": ({ s }) => later(<VoiceChatPage s={s} />),
  dictation: ({ dispatch }) => later(<DictationPage openHistory={() => dispatch({ type: "go", page: "history" })} />),
  vocabulary: () => later(<VocabularyPage />),
  history: ({ dispatch }) => later(<HistoryPage openSettings={() => dispatch({ type: "go", page: "privacy" })} openDictation={() => dispatch({ type: "go", page: "dictation" })} openMeetings={() => dispatch({ type: "go", page: "meetings" })} />),
};
