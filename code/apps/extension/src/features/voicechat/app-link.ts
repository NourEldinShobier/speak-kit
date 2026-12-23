import type { VoiceChatConnect, VoiceProblem } from "@speakkit/protocol";
import { Activity } from "./activity";
import { LinkFailure, type LinkDeps, type LinkHooks, type PageText, type VoiceLink } from "./link-types";
import { connectVoice, voiceStatus } from "./mint";
import { CONNECT_TIMEOUT_MS, Peer, type Goodbye } from "./peer";
import type { PageIndex } from "./search";

const TICK_MS = 50;
/** The app or the provider said no before a session existed. After any other failure the provider may have opened one, and bills it. */
const REFUSED = new Set<VoiceProblem>(["no-key", "provider-changed", "key-rejected", "no-credit", "rate-limited", "unpaired"]);

/** What a provider's events can do to the link that carries them. */
export interface DialectContext {
  send(ev: object): void;
  index: PageIndex | undefined;
  activity: Activity;
  /** the model is ready: it has the page and can hear */
  ready(): void;
  done(): void;
  cost(usd: number): void;
  problem(p: VoiceProblem): void;
  lost(): void;
}

/** One provider's events, for one connection. */
export interface Dialect {
  label: string;
  goodbye: Goodbye;
  event(e: object): void;
  /** the app is asked to open the session: from here on it may be billed */
  opening?(): void;
  /** no session was opened after all */
  refused?(): void;
  close?(): void;
}

/**
 * A model whose session the desktop app opens (Gemini Live, GPT-Live): this side sends its offer and the page to the app and gets only the answer back, so no
 * key or token of the provider is ever here. The voice then goes straight to the provider. Another page needs a new session.
 */
export class AppLink implements VoiceLink {
  private peer: Peer | undefined;
  private dialect: Dialect | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private deaf = false;
  /** the last send(), for a peer that does not exist yet */
  private sending = true;
  private closed: Promise<void> | undefined;
  private connected = false;
  private readonly leaving = new AbortController();
  private readonly provider: VoiceChatConnect["provider"];
  private readonly speak: (c: DialectContext) => Dialect;
  private readonly hooks: LinkHooks;
  private readonly deps: LinkDeps;

  constructor(model: { provider: VoiceChatConnect["provider"]; speak: (c: DialectContext) => Dialect }, hooks: LinkHooks, deps: LinkDeps) {
    this.provider = model.provider;
    this.speak = model.speak;
    this.hooks = hooks;
    this.deps = deps;
  }

  async prepare(): Promise<VoiceProblem | undefined> {
    const s = await voiceStatus(this.deps.app());
    if (!s.ok) return s.problem;
    if (s.provider !== this.provider) return "provider-changed";
    return s.hasKey ? undefined : "no-key";
  }

  async connect(stream: MediaStream, page: PageText): Promise<void> {
    let ready!: () => void;
    let refuse!: (p: VoiceProblem) => void;
    const started = new Promise<void>((res, rej) => {
      ready = res;
      refuse = (p) => rej(new LinkFailure(p));
    });
    started.catch(() => {
      // reported where it is awaited
    });
    // Until the model is ready every failure belongs to this call; after that it goes to the session.
    const problem = (p: VoiceProblem) => (this.connected ? this.hooks.problem(p) : refuse(p));
    const lost = () => {
      if (!this.connected) return refuse("offline");
      if (this.closed) return;
      void this.close();
      this.hooks.lost();
    };
    const send = (ev: object) => {
      this.deps.trace?.sending(ev);
      this.peer?.sendEvent(ev);
    };
    const activity = new Activity((e) => this.hooks.event(e));
    const done = () => this.hooks.event({ t: "response-done" });
    const dialect = (this.dialect = this.speak({ send, index: page.index, activity, ready, done, cost: (usd) => this.hooks.cost(usd), problem, lost }));
    const peer = (this.peer = new Peer({
      stream,
      label: dialect.label,
      onEvent: (e) => {
        this.deps.trace?.received(e);
        dialect.event(e);
      },
      onLost: lost,
    }));
    peer.deafen(this.deaf);
    if (!this.sending) peer.send(false);
    const sdp = await peer.offer(true);
    if (this.closed) throw new LinkFailure("offline");
    dialect.opening?.();
    const r = await connectVoice(this.deps.app(), { provider: this.provider, sdp, instructions: page.instructions, search: !!page.index }, this.leaving.signal);
    if (!r.ok) {
      if (REFUSED.has(r.problem)) dialect.refused?.();
      throw new LinkFailure(r.problem);
    }
    if (this.closed) throw new LinkFailure("offline");
    await peer.answer(r.sdp);
    const late = setTimeout(() => refuse("offline"), CONNECT_TIMEOUT_MS);
    await started.finally(() => clearTimeout(late));
    this.connected = true;
    peer.listen();
    this.timer = setInterval(() => activity.tick(peer.level("out")), TICK_MS);
  }

  setPage = () => false;
  send(on: boolean) {
    this.sending = on;
    this.peer?.send(on);
  }
  deafen(on: boolean) {
    this.deaf = on;
    this.peer?.deafen(on);
  }
  level = (which: "mic" | "out") => this.peer?.level(which) ?? 0;
  bytesSent = () => this.peer?.bytesSent() ?? Promise.resolve(0);

  close(): Promise<void> {
    if (this.closed) return this.closed;
    this.closed = Promise.resolve(); // set before the peer closes, which can call back
    this.leaving.abort();
    clearInterval(this.timer);
    this.dialect?.close?.();
    if (this.peer) this.closed = this.peer.close(this.dialect?.goodbye);
    return this.closed;
  }
}
