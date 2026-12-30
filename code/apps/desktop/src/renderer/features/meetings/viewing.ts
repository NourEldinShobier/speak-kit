import { useSyncExternalStore } from "react";

/** What the window shows, for the toasts: "sheet" (the narrow menu is open), "list" (the Meetings list), a meeting's view id, or null for anything else. */
let viewing: string | null = null;
const listeners = new Set<() => void>();

export function setViewing(next: string | null): void {
  if (next === viewing) return;
  viewing = next;
  listeners.forEach((l) => l());
}

export const useViewing = (): string | null =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => viewing,
  );

/** The "text is ready" toast says nothing new where the meeting is already in sight, and must not cover the menu. */
export const hidesReady = (seen: string | null, id: string): boolean => seen === "sheet" || seen === "list" || seen === id;
