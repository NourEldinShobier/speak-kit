import type { EngineState, PlayerState } from "@speakkit/protocol";
import type { PopupView } from "../../features/connection";
import type { VoicesState } from "../../features/voices";
import type { QueueItem } from "../../shared/client";

export interface PopupModel {
  view: PopupView;
  title: string;
  host: string;
  player: PlayerState | null;
  voice: string;
  speed: number;
  selection: string;
  /** characters of readable text on the page, for the time estimate */
  chars: number;
  next?: QueueItem | undefined;
  queued: number;
  engine?: EngineState | undefined;
  engineProgress?: number | undefined;
  voices: VoicesState;
  /** keyboard commands as Chrome has them assigned: name to shortcut */
  shortcuts: Record<string, string | undefined>;
  /** state of the "Open SpeakKit" deep link */
  launch: "idle" | "starting" | "failed" | "checking" | "unchanged";
  /** the automatic update of the extension gave up: the app has a newer build and a reload did not bring it in */
  updateFailed: boolean;
  /** the in-page UI is closed in this tab (its close button) */
  hidden: boolean;
}

export interface PopupActions {
  listenPage(): void;
  listenSelection(): void;
  readerView(): void;
  /** start a conversation about the page (or end the open one) */
  talk(): void;
  toggle(): void;
  stop(): void;
  replay(): void;
  seekMs(d: number): void;
  seekTo(ms: number): void;
  block(d: 1 | -1): void;
  setVoice(id: string): void;
  setSpeed(v: number): void;
  preview(id: string): void;
  playNext(): void;
  openApp(): void;
  download(): void;
  recheck(): void;
  options(): void;
  extSettings(): void;
  help(): void;
  learn(): void;
  /** bring the in-page UI back in this tab */
  showOnPage(): void;
}
