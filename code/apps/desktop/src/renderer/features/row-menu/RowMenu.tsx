import { DropdownMenu, IconButton } from "@speakkit/ui";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import "./row-menu.css";

/** Spread `rowProps` on the row and hand the state to its `<RowMenu />`. */
export function useRowMenu() {
  const [open, setOpen] = useState(false);
  const show = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    setOpen(true);
  };
  return {
    open,
    setOpen,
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
