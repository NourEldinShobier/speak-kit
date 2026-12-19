import { useEffect } from "react";
import { PAGES, SETTINGS_SUBS } from "../shared/ipc";
import { initShell, type Loc, type ShellState } from "./shell-model";

/** Dev only (`pnpm dev` restarts the app on a main-process change): where the shell was, so a restart lands on the same page. */
export const DEV_LOC_KEY = "speakkit.dev.loc";

export function parseLoc(raw: string | null): Loc | undefined {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Loc> | null;
    if (v && (PAGES as readonly unknown[]).includes(v.page) && (SETTINGS_SUBS as readonly unknown[]).includes(v.sub)) return { page: v.page!, sub: v.sub! };
  } catch {
    /* no saved location */
  }
  return undefined;
}

/** The shell's first state: the saved location in dev, else the usual start. */
export function initDevShell(): ShellState {
  const loc = import.meta.env.DEV ? parseLoc(localStorage.getItem(DEV_LOC_KEY)) : undefined;
  return loc ? { ...initShell(), hist: [loc] } : initShell();
}

export function useSaveLoc(loc: Loc): void {
  useEffect(() => {
    if (import.meta.env.DEV) localStorage.setItem(DEV_LOC_KEY, JSON.stringify(loc));
  }, [loc.page, loc.sub]); // eslint-disable-line react-hooks/exhaustive-deps
}
