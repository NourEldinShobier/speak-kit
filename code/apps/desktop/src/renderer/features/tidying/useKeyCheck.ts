import { useCallback, useEffect, useRef, useState } from "react";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import { dictation } from "../dictation-bridge";
import { checkKey, type Check } from "./model";

/** Keys are far longer than this; shorter text is still being typed. */
const SHORTEST_KEY = 20;
const TYPING_MS = 400;

/** The typed key and its check. A saved key is checked on opening; a typed one shortly after it is pasted. */
export function useKeyCheck(id: RewriteProviderId, saved: boolean) {
  const [key, setKey] = useState("");
  const [check, setCheck] = useState<Check>("idle");
  /** The saved key was refused: the entry field comes back for a new one. */
  const [refused, setRefused] = useState(false);
  const turn = useRef(0);
  const run = useCallback(
    async (value?: string) => {
      const mine = ++turn.current;
      setCheck("checking");
      const result = await checkKey(dictation, id, value);
      if (mine !== turn.current) return; // an older answer never overwrites a newer key's
      setCheck(result);
      if (value === undefined && result === "refused") setRefused(true);
    },
    [id],
  );
  useEffect(() => {
    turn.current++;
    setKey("");
    setCheck("idle");
    setRefused(false);
    if (saved) void run();
  }, [run, saved]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), [id]);
  const type = (value: string) => {
    clearTimeout(timer.current);
    turn.current++;
    setKey(value);
    setCheck("idle");
    if (value.trim().length >= SHORTEST_KEY) timer.current = setTimeout(() => void run(value.trim()), TYPING_MS);
  };
  return { key, setKey: type, refused, check, setCheck, recheck: () => void run(key.trim() || undefined) };
}
