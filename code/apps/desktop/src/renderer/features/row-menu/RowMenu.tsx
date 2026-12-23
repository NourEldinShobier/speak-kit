import { DropdownMenu, IconButton } from "@speakkit/ui";
import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import "./row-menu.css";

/** Spread `rowProps` on the row and hand the state to its `<RowMenu />`. */
export function useRowMenu() {
  const [open, setOpen] = useState(false);
  const from = useRef<HTMLElement | null>(null);
  const show = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    from.current = document.activeElement as HTMLElement | null;
    setOpen(true);
  };
  const change = (next: boolean) => {
    setOpen(next);
    // The hidden trigger goes with the menu; focus that fell to the page returns to where the menu was opened.
    if (!next) setTimeout(() => document.activeElement === document.body && from.current?.focus());
  };
  return {
    open,
    setOpen: change,
    rowProps: {
      onContextMenu: show,
      onKeyDown: (e: KeyboardEvent) => {
        if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") show(e);
      },
    },
  };
}

export type RowMenuState = ReturnType<typeof useRowMenu>;

export function RowMenu({ menu, label, children }: { menu: RowMenuState; label: string; children: ReactNode }) {
  return (
    <DropdownMenu open={menu.open} onOpenChange={menu.setOpen} className="row-menu" trigger={<IconButton name="dots" variant="ghost" label={label} size={28} />}>
      {children}
    </DropdownMenu>
  );
}

/** The same menu for a row that shows its actions as buttons instead of "...": right-click, Shift+F10 and the Menu key open it. */
export function ContextMenuOnly({ menu, label, children }: { menu: RowMenuState; label: string; children: ReactNode }) {
  if (!menu.open) return null;
  return (
    <DropdownMenu open onOpenChange={menu.setOpen} className="row-menu" trigger={<button type="button" className="row-menu__anchor" tabIndex={-1} aria-label={label} />}>
      {children}
    </DropdownMenu>
  );
}
