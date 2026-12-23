import type { ErrorCode, PlayerCommand, PlayerState, SentenceStart, VoiceDown } from "@speakkit/protocol";
import type { PlayerConfig, QueueItem } from "@speakkit/player";

export type { PlayerConfig, QueueItem };

/** Messages between the service worker and the offscreen player, plus extra worker requests beyond protocol/messages.ts. */

/** A voice chat command for the voice session in the offscreen document: what the page asked, or the result of the microphone window. */
import type { VoiceUp } from "./schemas";
export type VoiceCommand = VoiceUp | { t: "mic"; ok: boolean };

/** The port the voice document holds open to the worker: its heartbeat keeps the worker awake, and a closed port tells the document the worker is gone. */
export const VOICE_DOC_PORT = "speakkit-voice-doc";

export type ToOffscreen =
  | { to: "offscreen"; voice: VoiceCommand; tabId: number; sid: number; cfg?: { port: number; token: string } }
  | { to: "offscreen"; command: PlayerCommand; cfg: PlayerConfig }
  | { to: "offscreen"; query: "queue" | "state" }
  | { to: "offscreen"; autoPlay: boolean };

export type FromOffscreen =
  | { from: "offscreen"; kind: "state"; state: PlayerState }
  | { from: "offscreen"; kind: "sentence-start"; start: SentenceStart; tabId?: number }
  | { from: "offscreen"; kind: "queue"; queue: QueueItem[] }
  /** the voice session `sid` of `tabId` (the worker numbers sessions, so a late message of a dead one is ignored): what its page shows, that the microphone window is needed, or that the session is over */
  | { from: "offscreen"; kind: "voice"; tabId: number; sid: number; msg: VoiceDown | { t: "need-mic" } | { t: "closed" } }
  /** playback has been stopped for 60 s and nothing is queued: the worker may close the document */
  | { from: "offscreen"; kind: "idle" };

export type ConnResult<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };

/** The worker's answer to a message it could not serve: a fixed code, never exception text. */
export type WorkerFailure = { ok: false; error: "invalid-message" | "route-failed" };

/** Extra requests answered by the service worker. */
export type ExtraToBg =
  | { t: "get-health"; force?: boolean | undefined } // reply ConnResult<Health>, cached 3 s
  | { t: "get-voices" } // reply ConnResult<VoiceList>
  | { t: "get-queue" } // reply QueueItem[]
  | { t: "read"; mode: "page" | "selection" | "from-here"; tabId?: number | undefined; queue?: boolean | undefined } // reply { ok: boolean }
  | { t: "open-sidepanel"; windowId?: number | undefined }
  /** sent by the popup and side panel */
  | { t: "read-tab"; tabId?: number | undefined; mode: "page" | "selection"; queue?: boolean | undefined }
  | { t: "set-auto-play"; on: boolean }
  | { t: "preview"; voice: string; speed?: number | undefined; text: string }
  /** sent by the content script dock */
  | { t: "preview-voice"; voice: string }
  | { t: "open-app" }
  | { t: "voice-provider" } // reply VoiceChatStatus as the app sent it, or { ok: false }
  | { t: "launch-app" } // reply { ok, via } : opens the speakkit:// deep link (see features/connection/launch.ts)
  /** load the model ahead of the click; the worker debounces and ignores failures */
  | { t: "warm"; reason?: "popup" | "hover" | "selection" | "dock" | "options" | undefined }
  /** open or close the reader view of a tab (default: the active tab) */
  | { t: "reader"; tabId?: number | undefined; open: boolean }
  /** a compose box in the page has focus (or lost it): the extension does not restart while one is open */
  | { t: "editing"; on: boolean };

/** Popup to a tab's content script: bring the in-page UI back after its close button. Whether it is closed, the popup reads from the content script's slot (see useTab). */
export type TabUiMessage = { t: "tab-ui" };

export interface VoiceInfo {
  id: string;
  name: string;
  /** "US English, woman" / "British English, man" */
  desc: string;
  quality: string;
  gender?: "female" | "male";
  lang?: "en-US" | "en-GB";
}

/** Sent to the reading tab while the worker waits for the app to answer. */
export type ConnectingMessage = { t: "connecting"; on: boolean };

/** Broadcast by the worker to extension pages (in addition to BgToContent state / sentence-start). */
export type ExtraBroadcast = { t: "queue"; queue: QueueItem[] };
