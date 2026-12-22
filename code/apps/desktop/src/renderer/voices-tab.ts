export type VoicesTabRequest = "voices" | "chat";

/** An open Voices page hears which tab a navigation asked for: asking for the route it is already on does not remount it. A page that is not open starts on the tab of its route. */
const listeners = new Set<(tab: VoicesTabRequest) => void>();

export const requestVoicesTab = (tab: VoicesTabRequest): void => listeners.forEach((l) => l(tab));

/** Calls `listener` for each request while the page is open; returns the way to stop. */
export function onVoicesTab(listener: (tab: VoicesTabRequest) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
