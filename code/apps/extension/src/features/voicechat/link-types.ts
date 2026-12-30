import type { VoiceProblem } from "@speakkit/protocol";
import type { VoiceEvent } from "./machine";
import type { LocalDeps } from "./mint";
import type { PageIndex } from "./search";

/** What a link tells the session about its connection. */
export interface LinkHooks {
  /** the conversation moved: speech, the model's voice, a finished answer */
  event(e: VoiceEvent): void;
  /** what this connection has cost so far in US dollars, never a difference */
  cost(usd: number): void;
  /** ends the conversation */
  problem(p: VoiceProblem): void;
  /** the connection dropped by itself after it was open */
  lost(): void;
}

/** The page as the model gets it; `index` answers its searches when the instructions hold only an outline. */
export interface PageText {
  instructions: string;
  index?: PageIndex | undefined;
}

/** One connection with a voice model. The microphone stream belongs to the caller and survives it; a reconnect opens a new link. */
export interface VoiceLink {
  /** Before the microphone opens: resolves to the problem when a conversation cannot start (no key, another provider chosen). */
  prepare(): Promise<VoiceProblem | undefined>;
  /** Resolves when the model has the page and can hear; throws a LinkFailure. */
  connect(stream: MediaStream, page: PageText): Promise<void>;
  /** True: the open conversation has the new page. False: this provider needs a new link for it. Throws a LinkFailure when the page cannot be sent. */
  setPage(page: PageText): boolean;
  /** Off (mute, idle, cost cap): no audio leaves the page. */
  send(on: boolean): void;
  /** Mute or unmute the assistant's voice; the microphone is untouched. */
  deafen(on: boolean): void;
  level(which: "mic" | "out"): number;
  /** Audio bytes sent so far (tests check that nothing is sent while muted). */
  bytesSent(): Promise<number>;
  /** Tells the provider, then releases everything but the microphone. Nothing is sent or heard from the call on; resolves when the goodbye has had its time. Safe to call twice. */
  close(): Promise<void>;
}

export class LinkFailure extends Error {
  readonly problem: VoiceProblem;
  constructor(problem: VoiceProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface LinkDeps {
  /** the desktop app, asked anew for each call */
  app(): LocalDeps;
  /** where the Realtime models answer; tests point it at a fake */
  openAiBase: string;
  /** test builds: every event of the data channel, both ways */
  trace?: { received(e: object): void; sending(e: object): void } | undefined;
}
