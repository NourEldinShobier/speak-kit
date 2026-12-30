import { useEffect, useState } from "react";
import { hotkeyText } from "../../../shared/dictation/keys";
import type { HistoryItem } from "../../../shared/dictation/contract";
import type { DocMeta } from "../../../shared/library/contract";
import type { AppState } from "../../../shared/ipc";
import { dictation, useDictation } from "../dictation-bridge";
import { library } from "../library/api";
import { continueDoc, sortDocs } from "../library/model";
import { HomeView } from "./HomeView";

const RECENT = 3;

export interface HomePageProps {
  s: AppState;
  onContinue(id: string): void;
  onAdd(): void;
  onConnect(): void;
  onTry(): void;
  onHistory(): void;
}

export function HomePage({ s, ...go }: HomePageProps) {
  const status = useDictation();
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [recent, setRecent] = useState<HistoryItem[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Loaded again when a meeting's text changes and when the window is looked at again, so new items show without leaving the page.
  useEffect(() => {
    const load = () => void library.list().then(setDocs, () => setDocs([]));
    load();
    const off = window.speakkitTranscripts?.onPush(load);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      off?.();
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  // Reloads when the pushed dictation status says the history changed.
  useEffect(() => void dictation.historyRecent(RECENT).then(setRecent, () => setRecent([])), [status?.historyCount, status?.historyRev]);
  // Nothing is drawn before both answers, so the empty state never flashes.
  if (!docs || !recent) return null;
  const d = s.config.dictation;
  return (
    <HomeView
      {...go}
      doc={continueDoc(docs)}
      fresh={
        sortDocs(
          docs.filter((x) => x.openedAt === undefined && !x.finished),
          "added",
        )[0]
      }
      noDocs={docs.length === 0}
      retention={d.retention}
      recent={recent}
      speed={s.config.speed}
      hotkey={d.enabled ? hotkeyText(d.hotkey, s.platform) : null}
      connectBrowser={s.pairing.firstSeenMs === null}
      tryDictation={d.enabled && recent.length === 0}
      {...(d.mode === "toggle" && { tryKey: "home.tryBodyTap" as const })}
      {...(d.mode === "double-tap" && { tryKey: "home.tryBodyDouble" as const })}
      copied={copied}
      now={Date.now()}
      onCopy={(id) => void dictation.historyCopy(id).then((ok) => ok && setCopied(id))}
    />
  );
}
