import type { Api } from "../../shared/ipc";
import type { VoiceChat } from "./service";

/** The IPC methods for the voice chat keys. None returns a key; the renderer learns only whether one is saved. */
export function voiceChatHandlers(vc: VoiceChat) {
  return {
    voiceChatStatus: (company) => vc.status(company),
    voiceChatSetKey: (key, company) => vc.setKey(key, company),
    voiceChatRemoveKey: (company) => vc.removeKey(company),
    voiceChatTestKey: (company) => vc.testKey(company),
  } satisfies Partial<Api>;
}
