import type { DictationState } from "./types";

type Service = "openai" | "groq" | undefined;

/** How far the take being processed is: transcribed, sent online, rewritten or put in. */
export class Progress {
  private phase: "transcribing" | "pasting" = "transcribing";
  /** Ends the wait for the writer while one is running. */
  private skip: AbortController | undefined;
  /** The online send under way: the way to stop it, and the service while audio is going out. */
  private send: { stop: AbortController; to?: Service } | undefined;
  private readonly changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  get pasting(): boolean {
    return this.phase === "pasting";
  }

  state(): DictationState {
    if (this.phase === "transcribing" && this.send?.to) return { status: "transcribing", online: this.send.to };
    return this.phase === "transcribing" && this.skip ? { status: "transcribing", rewriting: true } : { status: this.phase };
  }

  /** The next take starts. */
  begin(): void {
    this.phase = "transcribing";
  }

  inserting(): void {
    this.phase = "pasting";
    this.changed();
  }

  rewriting(): { signal: AbortSignal; end(): void } {
    const stop = new AbortController();
    this.skip = stop;
    this.changed();
    return {
      signal: stop.signal,
      end: () => {
        if (this.skip === stop) this.skip = undefined;
        this.changed();
      },
    };
  }

  sending(): { signal: AbortSignal; to(service: Service): void; end(): void } {
    const send: { stop: AbortController; to?: Service } = { stop: new AbortController() };
    this.send = send;
    return {
      signal: send.stop.signal,
      to: (service) => {
        send.to = service;
        this.changed();
      },
      end: () => {
        if (this.send === send) this.send = undefined;
        this.changed();
      },
    };
  }

  skipRewrite(): void {
    this.skip?.abort();
  }

  stopSend(): void {
    this.send?.stop.abort();
  }
}
