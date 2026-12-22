/**
 * Page registry: ONE line per route id. To mount a feature page, build it under renderer/features/<name>/ (public interface in index.ts)
 * and add its line below. Nothing else in the shell changes. Settings pages have their own registry in settings.tsx.
 */
import { lazy, Suspense, type ComponentType, type Dispatch } from "react";
import type { AppState } from "../shared/ipc";
import { LibraryPage } from "./features/library";
import { Reader } from "./features/reader";
import type { MenuPage } from "./routes";
import type { OpenDoc, ShellAction } from "./shell-model";

export interface PageProps {
  s: AppState;
  dispatch: Dispatch<ShellAction>;
  /** The reading open in the library, if any. */
  doc: OpenDoc | null;
}

// Dictation's pages, styles and code load as a chunk on first use, so the shell paints without them.
const DictationPage = lazy(() => import("./features/dictation").then((m) => ({ default: m.DictationPage })));
// Voices (with its Voice chat tab) is not the landing page, so it stays out of the first paint too. Two lazy entries, so going from one route to the other remounts on the right tab.
const VoicesPage = lazy(() => import("./features/voice-chat").then((m) => ({ default: m.VoiceChatPage })));
const VoiceChatPage = lazy(() => import("./features/voice-chat").then((m) => ({ default: m.VoiceChatPage })));
// History holds the dictation history and the transcripts; it is rarely opened too.
const HistoryPage = lazy(() => import("./features/transcripts").then((m) => ({ default: m.HistoryRoute })));
const VocabularyPage = lazy(() => import("./features/vocabulary").then((m) => ({ default: m.VocabularyPage })));
const AppsPage = lazy(() => import("./features/apps").then((m) => ({ default: m.AppsPage })));
const later = (node: React.ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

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
    <LibraryPage s={s} onOpen={(id, autoplay) => dispatch({ type: "open-doc", doc: { id, autoplay } })} />
  );
}

export const PAGE_REGISTRY: Record<MenuPage, ComponentType<PageProps>> = {
  library: LibraryRoute,
  voices: ({ s }) => later(<VoicesPage s={s} initial="voices" />),
  "voice-chat": ({ s }) => later(<VoiceChatPage s={s} />),
  dictation: ({ dispatch }) => later(<DictationPage openHistory={() => dispatch({ type: "go", page: "history" })} />),
  modes: () => later(<AppsPage />),
  vocabulary: () => later(<VocabularyPage />),
  history: ({ dispatch }) => later(<HistoryPage openSettings={() => dispatch({ type: "go", page: "settings", sub: "storage" })} openDictation={() => dispatch({ type: "go", page: "dictation" })} />),
};
