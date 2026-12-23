import { VOICE_CHAT_PROVIDER_INFO, VOICE_SEARCH_TOOL, voiceChatSessionLimits, type VoiceChatSession, type VoiceProblem } from "@speakkit/protocol";
import { REALTIME_PRICES, type RealtimeUsage } from "./cost";
import { eventProblem, openAiCode, openAiProblem } from "./errors";
import { LinkFailure, type LinkDeps, type LinkHooks, type PageText, type VoiceLink } from "./link-types";
import { REALTIME_EVENTS } from "./machine";
import { mintSession, voiceStatus } from "./mint";
import { CONNECT_TIMEOUT_MS, Peer } from "./peer";
import type { ToolEvent } from "./search-tool";
import { Turns } from "./turns";
import { ignore } from "../../shared/ignore";

export const OPENAI_BASE = "https://api.openai.com";
/** A session.update over this is not sent: the instructions at their cap, the session fields around them and the JSON escaping of the page text fit with room to spare. */
const MAX_UPDATE_BYTES = 262_144;

/** A server event of the data channel that the session reacts to. */
export type RealtimeEvent = ToolEvent & { type: string; error?: { code?: string; type?: string }; transcript?: string; response?: ToolEvent["response"] & { usage?: RealtimeUsage } };

/** GPT Realtime 2.1 and its mini model over WebRTC. Authenticates with a short-lived client secret from the desktop app only. */
export class RealtimeLink implements VoiceLink {
  private peer: Peer | undefined;
  private session: VoiceChatSession | undefined;
  private deaf = false;
  /** the last send(), for a peer that does not exist yet */
  private sending = true;
  private connected = false;
  private readonly turns: Turns;
  private readonly provider: "openai-realtime" | "openai-realtime-mini";
  private readonly hooks: LinkHooks;
  private readonly deps: LinkDeps;

  constructor(provider: "openai-realtime" | "openai-realtime-mini", hooks: LinkHooks, deps: LinkDeps) {
    this.provider = provider;
    this.hooks = hooks;
    this.deps = deps;
    this.turns = new Turns(REALTIME_PRICES[provider], {
      send: (ev) => this.sendEvent(ev),
      answered: () => hooks.event({ t: "response-done" }),
      cost: hooks.cost,
    });
  }

  /** A fresh client secret from the app, or the problem to show. Each connection uses its own. */
  async prepare(): Promise<VoiceProblem | undefined> {
    const m = await mintSession(this.deps.app());
    if (!m.ok) {
      // The app has no client secret for a model of the other kind and says "unavailable"; its status tells whether that is the reason.
      const s = m.problem === "unavailable" ? await voiceStatus(this.deps.app()) : undefined;
      return s?.ok && s.provider !== this.provider ? "provider-changed" : m.problem;
    }
    if (m.session.model !== VOICE_CHAT_PROVIDER_INFO[this.provider].model) return "provider-changed";
    this.session = m.session;
    return undefined;
  }

  /** Offers the microphone, trades the SDP for the model's answer and configures the session once the data channel is open. */
  async connect(stream: MediaStream, page: PageText): Promise<void> {
    if (!this.session || this.session.expiresAt * 1000 < Date.now() + 5000) {
      const problem = await this.prepare(); // the permission window took its time
      if (problem) throw new LinkFailure(problem);
    }
    const { clientSecret, voice } = this.session!;
    const peer = (this.peer = new Peer({
      stream,
      label: "oai-events",
      onEvent: (e) => this.onEvent(e as RealtimeEvent),
      onLost: () => this.connected && this.hooks.lost(), // while connecting, this call reports the failure
    }));
    peer.deafen(this.deaf);
    if (!this.sending) peer.send(false);
    const open = peer.opened();
    const body = await peer.offer();
    let res: Response;
    try {
      res = await fetch(`${this.deps.openAiBase}/v1/realtime/calls`, {
        method: "POST",
        headers: { Authorization: `Bearer ${clientSecret}`, "Content-Type": "application/sdp" },
        body,
        signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
      });
    } catch {
      throw new LinkFailure("offline");
    }
    if (!res.ok) throw new LinkFailure(openAiProblem({ status: res.status, code: openAiCode(await res.json().catch(ignore)) }));
    await peer.answer(await res.text());
    await open;
    this.update(page, voice);
    peer.listen();
    this.connected = true;
  }

  private onEvent(e: RealtimeEvent) {
    if (typeof e.type !== "string") return;
    this.deps.trace?.received(e);
    const m = REALTIME_EVENTS[e.type];
    if (e.type === "response.done") this.turns.responseDone(e);
    else if (m) this.hooks.event(m);
    else if (e.type === "error") {
      const p = eventProblem(e);
      if (p) this.hooks.problem(p);
    }
  }

  setPage(page: PageText) {
    this.update(page);
    return true;
  }

  /**
   * Cost control: low reasoning, short answers, old turns dropped at a token limit, server VAD (the model hears turns, nothing is sent while the track is off).
   * Throws a LinkFailure when the update is over the size cap ("too-long") or the channel refuses it ("unavailable"): the model must not run without the page.
   */
  private update({ instructions, index }: PageText, voice?: string) {
    this.turns.index = index;
    const session = {
      type: "realtime",
      instructions,
      ...voiceChatSessionLimits(),
      tools: index ? [VOICE_SEARCH_TOOL] : [],
      tool_choice: "auto",
      reasoning: { effort: "low" },
      audio: { input: { turn_detection: { type: "server_vad", silence_duration_ms: 600, create_response: true, interrupt_response: true } }, ...(voice ? { output: { voice } } : {}) },
    };
    if (!this.peer?.ready) return;
    const update = { type: "session.update", session };
    if (new TextEncoder().encode(JSON.stringify(update)).length > MAX_UPDATE_BYTES) throw new LinkFailure("too-long");
    if (!this.peer.sendEvent(update)) throw new LinkFailure("unavailable");
  }

  private sendEvent(ev: object) {
    this.deps.trace?.sending(ev);
    this.peer?.sendEvent(ev);
  }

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
  close = () => this.peer?.close() ?? Promise.resolve();
}
