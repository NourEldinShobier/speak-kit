import type { AppState } from "../../../shared/ipc";
import { VoicesPage } from "../voices";
import { VoiceChatCard } from "./VoiceChatCard";

/** The Voices page with its Voice chat tab filled in: the voice-chat route opens on that tab, the voices route on the list. */
export function VoiceChatPage({ s, initial = "chat" }: { s: AppState; initial?: "voices" | "chat" }) {
  return <VoicesPage s={s} initial={initial} chat={<VoiceChatCard s={s} />} />;
}
