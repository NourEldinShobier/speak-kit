import { useCallback, useEffect, useState } from "react";
import { RELOAD_KEY, gaveUp } from "./self-update";
import { getHealth, type HealthResult } from "../../shared/client";
import { localValue, runningVersion } from "../../shared/extension-info";

/** Health through the service worker (it caches 3 s). Polls while mounted and the page is visible. */
export function useHealth(pollMs = 3000): { result: HealthResult | null; refresh: () => Promise<HealthResult> } {
  const [result, setResult] = useState<HealthResult | null>(null);
  const refresh = useCallback(async () => {
    const r = await getHealth(true);
    setResult(r);
    return r;
  }, []);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      if (document.hidden) return;
      const r = await getHealth();
      if (live) setResult(r);
    };
    void tick();
    const id = setInterval(tick, pollMs);
    document.addEventListener("visibilitychange", tick); // tick itself skips a hidden page
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [pollMs]);
  return { result, refresh };
}

/** The automatic update of this extension gave up: the app has a newer build, a reload for it was done, and the old one still runs. */
export function useUpdateGaveUp(h: HealthResult | null): boolean {
  const [last, setLast] = useState<{ version: string; at: number } | undefined>();
  useEffect(() => {
    void localValue(RELOAD_KEY).then((r) => setLast(r[RELOAD_KEY] as { version: string; at: number } | undefined));
  }, []);
  return h?.ok === true && gaveUp(runningVersion(), h.health.extensionVersion, last);
}

type ConnState = "checking" | "ok" | "offline" | "token";
export function connState(h: HealthResult | null): ConnState {
  if (!h) return "checking";
  if (h.ok) return "ok";
  return h.error === "token-rejected" ? "token" : "offline";
}
