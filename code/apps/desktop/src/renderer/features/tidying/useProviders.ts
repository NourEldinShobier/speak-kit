import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { RewriteProviderList } from "../../../shared/dictation/contract";
import { dictation, useDictation } from "../dictation-bridge";

/** The writers and which have a key; read again whenever the dictation status moves. */
export function useProviders(): { list: RewriteProviderList | null; reload(): Promise<void> } {
  const status = useDictation();
  const writer = status?.settings.rewriteWriter;
  const keySaved = status?.rewriteKey;
  const [list, setList] = useState<RewriteProviderList | null>(null);
  const reload = useCallback(() => dictation.rewriteProviders().then(setList, () => undefined), []);
  const speech = status?.settings.speechWriter;
  useEffect(() => void reload(), [reload, writer, keySaved, speech]);
  return { list, reload };
}

const watch = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

/** Whether the computer has a network. */
export const useOnline = (): boolean => useSyncExternalStore(watch, () => navigator.onLine);
