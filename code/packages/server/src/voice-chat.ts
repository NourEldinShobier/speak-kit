import type { VoiceChatConnect, VoiceChatConnectErrorCode, VoiceChatErrorCode, VoiceChatProvider, VoiceChatSession } from "@speakkit/protocol";

export type MintResult = { ok: true; session: VoiceChatSession } | { ok: false; code: VoiceChatErrorCode };
export type ConnectResult = { ok: true; sdp: string } | { ok: false; code: VoiceChatConnectErrorCode };

/** What the host app provides for voice chat. It owns the API keys; the server never sees one. */
export interface VoiceChatService {
  /** The provider the person chose. The only one that gets the voice and the page text. */
  provider(): VoiceChatProvider;
  /** A key is saved for the chosen provider. */
  hasKey(): Promise<boolean>;
  /** Asks OpenAI for a short-lived Realtime client secret; "unavailable" unless a Realtime model is chosen. Aborts with `signal`. */
  mint(signal: AbortSignal): Promise<MintResult>;
  /** Opens a session at the provider with the offer of the extension and returns the answer. Aborts with `signal`. */
  connect(req: VoiceChatConnect, signal: AbortSignal): Promise<ConnectResult>;
  /** The conversation in the browser holds the microphone (true, reported every few seconds) or let it go (false). */
  mic?(held: boolean): void;
}

export const MINTS_PER_WINDOW = 10;
const WINDOW_MS = 60_000;

/** Sliding-window limit on mint attempts (failed ones count too), so a bug or a hostile local client cannot spend money in a loop. */
export class MintLimiter {
  #times: number[] = [];
  #max: number;
  #now: () => number;
  constructor(max = MINTS_PER_WINDOW, now: () => number = Date.now) {
    this.#max = max;
    this.#now = now;
  }

  /** Records an attempt and returns 0, or the seconds to wait when the limit is reached (the attempt is then not recorded). */
  take(): number {
    const t = this.#now();
    this.#times = this.#times.filter((x) => t - x < WINDOW_MS);
    if (this.#times.length >= this.#max) return Math.ceil((this.#times[0]! + WINDOW_MS - t) / 1000);
    this.#times.push(t);
    return 0;
  }
}
