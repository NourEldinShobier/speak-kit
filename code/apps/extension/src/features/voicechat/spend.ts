import type { VoiceUsage } from "@speakkit/protocol";

/** Soft cap of one conversation in US dollars: past it the pill warns and the conversation ends politely. */
export const SESSION_CAP_USD = 0.5;
/** After the cost cap the pill warns first: until the answer that is playing is spoken (at most this long), or a moment when nothing is playing. */
const PLAYING_MS = 25_000;
const QUIET_MS = 4000;
const AFTER_AUDIO_MS = 1500;

export interface SpendHooks {
  /** the model's voice is playing right now */
  playing(): boolean;
  /** the soft cost cap was reached: warn and stop listening */
  warn(): void;
  /** the warning is over: end the conversation */
  end(): void;
}

/** What one conversation has cost over all its connections: a reconnect or another page never starts the count again. */
export class Spend {
  capped = false;
  private readonly links: number[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly capUsd: number;
  private readonly hooks: SpendHooks;

  constructor(capUsd: number, hooks: SpendHooks) {
    this.capUsd = capUsd;
    this.hooks = hooks;
  }

  get usd() {
    return this.links.reduce((a, b) => a + b, 0);
  }

  /** A new connection: call the result with what that connection has cost so far. */
  link(): (usd: number) => void {
    const i = this.links.push(0) - 1;
    return (usd) => {
      this.links[i] = usd;
      if (this.capped || this.usd < this.capUsd) return;
      this.capped = true;
      this.hooks.warn();
      this.later(this.hooks.playing() ? PLAYING_MS : QUIET_MS);
    };
  }

  /** The model's voice stopped: past the cap, the conversation ends right after. */
  audioStopped() {
    if (this.capped) this.later(AFTER_AUDIO_MS);
  }

  /** The usage the pill shows; undefined until something was billed. */
  usage(): VoiceUsage | undefined {
    return this.usd > 0 ? { costUsd: this.usd, ...(this.capped ? { capped: true } : {}) } : undefined;
  }

  stop() {
    clearTimeout(this.timer);
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hooks.end(), ms);
  }
}
