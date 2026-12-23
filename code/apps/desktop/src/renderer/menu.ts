import { useEffect, useSyncExternalStore, type Dispatch } from "react";
import { MENU_STORE, type ShellAction } from "./shell-model";

export type MenuMode = "full" | "rail" | "sheet";

/** Under 900 px the menu is the rail, and the toggle opens the full menu over the panel. */
export const menuMode = (narrow: boolean, side: boolean, sheet: boolean): MenuMode => {
  if (narrow) return sheet ? "sheet" : "rail";
  return side ? "full" : "rail";
};

const query = () => window.matchMedia("(max-width: 899px)");
const subscribe = (changed: () => void) => {
  const q = query();
  q.addEventListener("change", changed);
  return () => q.removeEventListener("change", changed);
};

const toggleButton = () => document.querySelector<HTMLElement>("[data-menu-toggle]");

/** The menu's state for the shell, and what closes the sheet. */
export function useMenu(side: boolean, sheet: boolean, dispatch: Dispatch<ShellAction>) {
  const narrow = useSyncExternalStore(subscribe, () => query().matches);
  const mode = menuMode(narrow, side, sheet);
  const open = mode === "sheet";
  const close = () => {
    if (!open) return;
    dispatch({ type: "sheet", open: false });
    toggleButton()?.focus();
  };

  useEffect(() => localStorage.setItem(MENU_STORE, side ? "full" : "rail"), [side]);
  // A sheet never survives a resize across 900 px.
  useEffect(() => dispatch({ type: "sheet", open: false }), [narrow, dispatch]);
  useEffect(() => {
    if (!open) return;
    document.querySelector<HTMLElement>('.sk-side [aria-current="page"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      dispatch({ type: "sheet", open: false });
      toggleButton()?.focus();
    };
    // The body is covered by the sheet's backdrop; this is for the title bar above it.
    const down = (e: PointerEvent) => {
      const el = e.target as Element;
      if (el.closest(".sk-title") && !el.closest("[data-menu-toggle]")) dispatch({ type: "sheet", open: false });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", down);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", down);
    };
  }, [open, dispatch]);

  return {
    mode,
    close,
    toggle: () => dispatch(narrow ? { type: "sheet", open: !sheet } : { type: "toggle-side" }),
  };
}
