import type { VoiceChatProvider, VoiceView } from "@speakkit/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

/**
 * Whole conversations against fakes: the desktop app and OpenAI behind `fetch`, the model behind a fake peer connection. The same course runs for every
 * provider; `MODELS` says how each one tells it.
 */
type Json = Record<string, unknown>;
const PAGE = { url: "https://a.example/x", title: "The Long Harbor", text: "FIRSTPAGE the harbor wakes." };

class Channel {
  readyState = "connecting";
  sent: Json[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  readonly label: string;
  constructor(label: string) {
    this.label = label;
  }
  send(s: string) {
    this.sent.push(JSON.parse(s) as Json);
  }
  close() {
    this.readyState = "closed";
  }
}
class FakePeer {
  static all: FakePeer[] = [];
  dc!: Channel;
  connectionState = "new";
  iceGatheringState = "complete";
  localDescription = { sdp: "OFFER" };
  onconnectionstatechange: (() => void) | null = null;
  sender = { track: { kind: "audio" } as object | null, replaceTrack: async (t: object | null) => void (this.sender.track = t) };
  constructor() {
    FakePeer.all.push(this);
  }
  addTrack() {}
  createDataChannel = (label: string) => (this.dc = new Channel(label));
  createOffer = async () => (offered.push([track.enabled, !!this.sender.track]), {});
  setLocalDescription = async () => {};
  async setRemoteDescription() {
    this.dc.readyState = "open";
    this.dc.onopen?.();
    const hello = model.hello;
    if (hello) queueMicrotask(() => this.say(hello));
  }
  getSenders = () => [this.sender];
  close() {
    this.connectionState = "closed";
  }
  say(e: Json) {
    this.dc.onmessage?.({ data: JSON.stringify(e) });
  }
  drop() {
    this.connectionState = "failed";
    this.onconnectionstatechange?.();
  }
}
const peer = () => FakePeer.all.at(-1)!;
/** at each offer: the microphone track is on, and it is attached to the connection */
let offered: [boolean, boolean][] = [];

interface Model {
  company: string;
  /** what the model says when it is ready */
  hello?: Json;
  hears(): Promise<void>;
  thinks(): Promise<void>;
  speaks(): Promise<void>;
  stops(): Promise<void>;
  /** a bill of at least the cap */
  bill(): Promise<void>;
  search: Json[];
  goodbye?: string;
  /** what the provider says when the session is over */
  over?: Json;
  refused(code: string): void;
}
const wait = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms));
const say = async (e: Json) => {
  peer().say(e);
  await wait(0);
};
let loudness = 0;
const bySound = {
  thinks: () => wait(900),
  speaks: async () => {
    loudness = 0.3;
    await wait(300);
  },
  stops: async () => {
    loudness = 0;
    await wait(800);
  },
};
const realtime: Model = {
  company: "https://api.openai.com",
  hears: () => say({ type: "input_audio_buffer.speech_started" }),
  thinks: () => say({ type: "input_audio_buffer.speech_stopped" }),
  speaks: () => say({ type: "output_audio_buffer.started" }),
  stops: () => say({ type: "output_audio_buffer.stopped" }),
  bill: () => say({ type: "response.done", response: { usage: { output_token_details: { audio_tokens: 30_000 } } } }),
  search: [{ type: "response.done", response: { output: [{ type: "function_call", name: "search_page", call_id: "c1", arguments: '{"query":"P7S1"}' }] } }],
  refused: (code) => (app.session = { status: 424, body: { code } }),
};
const throughApp = { company: "http://127.0.0.1:47615", refused: (code: string) => void (app.connect = { status: 424, body: { code } }) };
const MODELS: Record<VoiceChatProvider, Model> = {
  "openai-realtime": realtime,
  "openai-realtime-mini": realtime,
  "openai-live": {
    ...throughApp,
    ...bySound,
    hello: { type: "session.started" },
    hears: () => say({ type: "session.input_transcript.delta", delta: "wh" }),
    bill: () => say({ type: "session.usage.updated", usage: { seconds: 700 } }),
    search: [
      { type: "response.event", delegation_id: "d1", event: { type: "response.output_item.done", item: { type: "function_call", name: "search_page", call_id: "c1", arguments: '{"query":"P7S1"}' } } },
      { type: "response.event", delegation_id: "d1", event: { type: "response.completed", response: { output: [] } } },
    ],
    goodbye: "session.close",
    over: { type: "session.closed", reason: "client", usage: { seconds: 20 } },
  },
  "gemini-live": {
    ...throughApp,
    ...bySound,
    hello: { event_type: "interaction.connected" },
    hears: async () => {
      await say({ event_type: "output.transcript.start", transcript_id: "t1", source: "user" });
      await say({ event_type: "output.transcript.delta", transcript_id: "t1", transcription_type: "interim", text: "wh" });
    },
    bill: () => say({ event_type: "usage_update", output_tokens_by_modality: [{ modality: "audio", tokens: 50_000 }] }),
    search: [{ event_type: "function_call", call_id: "c1", name: "search_page", arguments: { query: "P7S1" } }],
    goodbye: "interaction.cancel",
    over: { event_type: "interaction.cancelled" },
  },
};
const PROVIDERS = Object.keys(MODELS) as VoiceChatProvider[];

let model: Model;
interface Answer {
  status: number;
  body: Json;
}
const app: {
  provider: VoiceChatProvider | undefined;
  hasKey: boolean;
  session: Answer | undefined;
  connect: Answer | undefined;
  calls: { url: string; body: string }[];
  down: boolean;
  hang: boolean;
} = {
  provider: undefined,
  hasKey: true,
  session: undefined,
  connect: undefined,
  calls: [],
  down: false,
  hang: false,
};
const to = (path: string) => app.calls.filter((c) => c.url.endsWith(path));

const json = (a: Answer) => new Response(JSON.stringify(a.body), { status: a.status });

function sessionAnswer() {
  if (app.provider === "openai-live" || app.provider === "gemini-live") return json(app.session ?? { status: 502, body: { code: "unavailable" } }); // as the app does
  const name = app.provider === "openai-realtime-mini" ? "gpt-realtime-2.1-mini" : "gpt-realtime-2.1";
  return json(app.session ?? { status: 200, body: { clientSecret: "ek_test", expiresAt: Date.now() / 1000 + 600, model: name, voice: "marin" } });
}

async function fakeFetch(url: string, init: RequestInit = {}) {
  app.calls.push({ url, body: String(init.body ?? "") });
  if (app.down) throw new TypeError("down");
  if (url.endsWith("/status")) return json({ status: 200, body: { hasKey: app.hasKey, ...(app.provider ? { provider: app.provider } : {}) } });
  if (url.endsWith("/mic")) return new Response(null, { status: 204 });
  if (url.endsWith("/session")) return sessionAnswer();
  if (url.endsWith("/connect") && app.hang) return new Promise<Response>((_, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted"))));
  if (url.endsWith("/connect")) return json(app.connect ?? { status: 200, body: { provider: app.provider, sdp: "ANSWER" } });
  if (url === "https://api.openai.com/v1/realtime/calls") return new Response("ANSWER", { status: 201 });
  throw new Error(`unexpected call ${url}`);
}

const track = { kind: "audio", enabled: true, readyState: "live", stop: vi.fn(), addEventListener() {} };
let views: VoiceView[] = [];
let grabs = 0;
/** `closed` messages to the worker, which then closes the document */
let closed = 0;
/** Chrome asks the person for the microphone */
let askMic: () => Promise<void> = async () => {};
let onVoice: (typeof import("./voice"))["onVoice"];
const view = () => views.at(-1)!;
const command = (voice: Json) => onVoice({ to: "offscreen", tabId: 7, sid: 1, cfg: { port: 47615, token: "tok" }, voice } as never);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakePeer.all = [];
  views = [];
  grabs = 0;
  loudness = 0;
  track.stop.mockClear();
  Object.assign(app, { hasKey: true, session: undefined, connect: undefined, calls: [], down: false, hang: false });
  track.enabled = true;
  offered = [];
  closed = 0;
  askMic = async () => {};
  const node = { connect() {} };
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  vi.stubGlobal(
    "AudioContext",
    class {
      createAnalyser = () => ({ fftSize: 512, connect() {}, getByteTimeDomainData: (b: Uint8Array) => b.fill(128 + Math.round((loudness * 128) / 4)) });
      createMediaStreamSource = () => node;
      resume = async () => {};
      close = async () => {};
    },
  );
  vi.stubGlobal("Audio", class {});
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => (grabs++, await askMic(), { getTracks: () => [track], getAudioTracks: () => [track] }) } });
  vi.stubGlobal("chrome", {
    runtime: {
      connect: () => ({ postMessage() {}, disconnect() {}, onDisconnect: { addListener() {} } }),
      sendMessage: async (m: { msg: { t: string; view: VoiceView } }) => void (m.msg.t === "view" ? views.push(m.msg.view) : m.msg.t === "closed" && closed++),
    },
  });
  ({ onVoice } = await import("./voice"));
});
afterEach(async () => {
  command({ t: "end" });
  await wait(600); // the goodbye
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start(provider: VoiceChatProvider, page = PAGE) {
  app.provider = provider;
  model = MODELS[provider];
  command({ t: "start", page, provider });
  await wait(20);
}

describe.each(PROVIDERS)("a conversation with %s", (provider) => {
  it("starts: the page goes to the chosen company only, and the microphone opens after the check", async () => {
    await start(provider);
    expect(view().phase).toBe("idle");
    const holds = JSON.stringify([app.calls.filter((c) => c.body.includes("FIRSTPAGE")), peer().dc.sent]);
    expect(holds).toContain("FIRSTPAGE");
    expect(new Set(app.calls.map((c) => new URL(c.url).origin))).toEqual(new Set(["http://127.0.0.1:47615", model.company]));
    if (model.goodbye) {
      expect(JSON.parse(to("/connect")[0]!.body)).toMatchObject({ provider, sdp: "OFFER", search: false });
      expect(to("/session")).toEqual([]);
    } else expect(peer().dc.sent[0]).toMatchObject({ type: "session.update", session: { tools: [], audio: { output: { voice: "marin" } } } });
  });

  it("talks: listening, thinking, speaking, and back; an interruption goes to listening", async () => {
    await start(provider);
    await model.hears();
    expect(view().phase).toBe("listening");
    await model.thinks();
    expect(view().phase).toBe("thinking");
    await model.speaks();
    expect(view().phase).toBe("speaking");
    await model.hears();
    expect(view().phase).toBe("listening");
    await model.thinks();
    await model.speaks();
    await model.stops();
    expect(view().phase).toBe("idle");
  });

  it("mute detaches the microphone and unmute brings it back", async () => {
    await start(provider);
    command({ t: "mute", on: true });
    expect([track.enabled, peer().sender.track]).toEqual([false, null]);
    command({ t: "mute", on: false });
    expect([track.enabled, peer().sender.track]).toEqual([true, track]);
  });

  it("answers a search from the page", async () => {
    const text = Array.from({ length: 2500 }, (_, i) => `P${i}S1 the quiet harbor wakes before the ferry.`).join("\n\n");
    await start(provider, { ...PAGE, text });
    for (const e of model.search) await say(e);
    const answers = peer().dc.sent.filter((e) => e.type !== "session.update");
    expect(JSON.stringify(answers[0])).toContain("P7S1 the quiet harbor");
    expect(JSON.stringify(answers[0])).toContain('"c1"');
    expect(answers.slice(1).map((e) => e.type)).toEqual(provider === "gemini-live" ? [] : ["response.create"]);
  });

  it("another page: the model gets the new text from the same provider, and the microphone stays", async () => {
    await start(provider);
    command({ t: "update", page: { ...PAGE, text: "SECONDPAGE another article." } });
    await wait(1000);
    expect(view().phase).toBe("idle");
    expect(FakePeer.all).toHaveLength(model.goodbye ? 2 : 1); // the Realtime models take it in the open session
    const last = model.goodbye ? to("/connect").at(-1)!.body : JSON.stringify(peer().dc.sent.at(-1));
    expect(last).toContain("SECONDPAGE");
    expect(last).not.toContain("FIRSTPAGE");
    expect([grabs, track.stop.mock.calls.length, track.enabled]).toEqual([1, 0, true]);
    if (model.goodbye) {
      expect(JSON.stringify(FakePeer.all[0]!.dc.sent.at(-1))).toContain(model.goodbye);
      expect(FakePeer.all[0]!.connectionState).toBe("closed");
      expect(JSON.parse(last)).toMatchObject({ provider });
    }
  });

  it("a lost connection: five tries with the same provider, then offline", async () => {
    await start(provider);
    peer().drop();
    await wait(0);
    expect(view()).toMatchObject({ phase: "reconnecting", attempt: 1 });
    await wait(1000);
    expect(view().phase).toBe("idle");
    const before = app.calls.length;
    app.down = true;
    peer().drop();
    await wait(60_000);
    expect(view()).toMatchObject({ phase: "ended", problem: "offline" });
    const tries = app.calls.slice(before).filter((c) => /\/(status|session)$/.test(c.url));
    expect(tries).toHaveLength(5);
    expect(new Set(app.calls.map((c) => new URL(c.url).origin))).toEqual(new Set(["http://127.0.0.1:47615", model.company]));
  });

  it("a refused key ends it at once, also while reconnecting", async () => {
    app.provider = provider;
    MODELS[provider].refused("key-rejected");
    await start(provider);
    expect(view()).toMatchObject({ phase: "ended", problem: "key-rejected" });
    app.session = app.connect = undefined;
    await start(provider);
    expect(view().phase).toBe("idle");
    model.refused("key-rejected");
    peer().drop();
    await wait(1000);
    expect(view()).toMatchObject({ phase: "ended", problem: "key-rejected" });
    expect(track.stop).toHaveBeenCalled();
  });

  it("no key: nothing is recorded or sent", async () => {
    app.hasKey = false;
    if (!MODELS[provider].goodbye) app.session = { status: 409, body: { code: "no-key" } };
    await start(provider);
    expect(view()).toMatchObject({ phase: "ended", problem: "no-key" });
    expect([grabs, FakePeer.all.length]).toEqual([0, 0]);
    expect(JSON.stringify(app.calls)).not.toContain("FIRSTPAGE");
  });

  it("another provider chosen in the app since the card: nothing is sent, and nothing falls back", async () => {
    app.provider = provider;
    model = MODELS[provider];
    for (const other of PROVIDERS.filter((p) => p !== provider)) {
      app.provider = other;
      command({ t: "start", page: PAGE, provider });
      await wait(20);
      expect(view()).toMatchObject({ phase: "ended", problem: "provider-changed" });
    }
    expect([grabs, FakePeer.all.length]).toEqual([0, 0]);
  });

  it("another provider chosen during the conversation: the next reconnect ends it at once and says so", async () => {
    for (const other of PROVIDERS.filter((p) => p !== provider)) {
      await start(provider);
      app.provider = other;
      peer().drop();
      await wait(1000);
      expect(view()).toMatchObject({ phase: "ended", problem: "provider-changed" });
    }
  });

  it("mute pressed while connecting holds from the first moment, also in a reconnect", async () => {
    let allow = () => {};
    askMic = () => new Promise((r) => (allow = r));
    await start(provider);
    command({ t: "mute", on: true });
    allow();
    await wait(20);
    expect([view().phase, view().muted, offered]).toEqual(["idle", true, [[false, false]]]);
    command({ t: "mute", on: false });
    expect([track.enabled, peer().sender.track]).toEqual([true, track]);
    peer().drop();
    await wait(10); // between two connections
    command({ t: "mute", on: true });
    await wait(1000);
    expect([view().phase, offered[1]]).toEqual(["idle", [false, false]]);
  });

  it("the spending cap: warns, stops listening, ends with the cost", async () => {
    await start(provider);
    await model.bill();
    expect(view().phase).toBe("cost-warning");
    expect(peer().sender.track).toBeNull();
    await wait(4100);
    expect(view()).toMatchObject({ phase: "ended", usage: { capped: true } });
    expect(view().usage!.costUsd).toBeGreaterThanOrEqual(0.5);
  });

  it("End releases the microphone at once and closes the connection", async () => {
    await start(provider);
    command({ t: "end" });
    expect(view().phase).toBe("ended");
    expect(track.stop).toHaveBeenCalled();
    if (model.goodbye) {
      expect(JSON.stringify(peer().dc.sent.at(-1))).toContain(model.goodbye);
      command({ t: "end" }); // the worker can ask twice
      await wait(400);
      expect([closed, peer().connectionState]).toEqual([0, "new"]); // the document must live until the goodbye had its time
    }
    await wait(100);
    expect([closed, peer().connectionState]).toEqual([1, "closed"]);
  });

  it("the provider's own word that it is over ends the wait, and a new conversation does not wait at all", async () => {
    await start(provider);
    const old = peer();
    command({ t: "end" });
    if (model.over) old.say(model.over);
    await wait(0);
    expect([closed, old.connectionState]).toEqual([1, "closed"]);
    await start(provider);
    command({ t: "end" });
    onVoice({ to: "offscreen", tabId: 7, sid: 2, cfg: { port: 47615, token: "tok" }, voice: { t: "start", page: PAGE, provider } } as never);
    await wait(20);
    expect(view().phase).toBe("idle");
    await wait(600);
    onVoice({ to: "offscreen", tabId: 7, sid: 2, voice: { t: "end" } } as never);
    expect(view().phase).toBe("ended"); // the late goodbye of the first did not take the new one with it
  });

  it("an error event the app does not know never shows its text; it ends the talk unless the provider reports the end by itself (GPT-Live)", async () => {
    await start(provider);
    await say({ type: "error", event_type: "error", error: { code: "strange", message: "SECRETTEXT" } });
    if (provider === "openai-live") expect(view().phase).toBe("idle");
    else expect(view()).toMatchObject({ phase: "ended", problem: "unavailable" });
    expect(JSON.stringify(views)).not.toContain("SECRETTEXT");
  });
});

describe("what only some providers do", () => {
  it("GPT-Live bills silence: the cap ends a talk in which nobody speaks, at about ten minutes, and counts a dropped session too", async () => {
    await start("openai-live");
    expect(view().usage?.costUsd).toBeCloseTo(0.0125, 4);
    for (let i = 0; i < 6; i++) {
      await wait(60_000);
      await model.hears(); // keeps the quiet timer away
    }
    expect(view().usage?.costUsd).toBeCloseTo(0.3, 1);
    peer().drop();
    await wait(1000);
    expect(view().phase).toBe("idle");
    for (let i = 0; i < 4; i++) {
      await wait(60_000);
      await model.hears();
    }
    await wait(5000);
    expect(view()).toMatchObject({ phase: "ended", usage: { capped: true } });
  });

  it("GPT-Live: expired reconnects, blocked content ends, a broken search backend matters only for a page that needs it", async () => {
    await start("openai-live");
    await say({ type: "error", error: { type: "invalid_request_error", code: "responses_validation_failed" } });
    expect(view().phase).toBe("idle");
    await say({ type: "session.closed", reason: "expired", usage: { seconds: 30 } });
    expect(view().phase).toBe("reconnecting");
    await wait(1000);
    await say({ type: "session.closed", reason: "content" });
    expect(view()).toMatchObject({ phase: "ended", problem: "unavailable" });
  });

  it("GPT-Live: a refused command changes nothing, an empty account ends it, and before the session started every error does", async () => {
    await start("openai-live");
    for (const code of ["tool_outputs_required", "rate_limit_exceeded", "moderation_blocked"]) await say({ type: "error", error: { code } });
    expect(view().phase).toBe("idle");
    await say({ type: "error", error: { code: "insufficient_quota" } });
    expect(view()).toMatchObject({ phase: "ended", problem: "no-credit" });

    app.provider = "openai-live";
    model = { ...MODELS["openai-live"], hello: { type: "error", error: { code: "strange" } } };
    command({ t: "start", page: PAGE, provider: "openai-live" });
    await wait(20);
    expect(view()).toMatchObject({ phase: "ended", problem: "unavailable" });
  });

  it("GPT-Live: a broken search backend ends a talk about a page that needs it", async () => {
    await start("openai-live", { ...PAGE, text: Array.from({ length: 2500 }, (_, i) => `P${i}S1 the quiet harbor wakes before the ferry.`).join("\n\n") });
    await say({ type: "error", error: { code: "responses_validation_failed" } });
    expect(view()).toMatchObject({ phase: "ended", problem: "unavailable" });
  });

  it("GPT-Live: session requests that may have reached OpenAI count their 15 seconds, refused ones do not", async () => {
    await start("openai-live");
    app.connect = { status: 503, body: { code: "offline" } };
    peer().drop();
    await wait(60_000);
    expect(view()).toMatchObject({ phase: "ended", problem: "offline" });
    expect(to("/connect")).toHaveLength(6);
    expect(view().usage?.costUsd).toBeCloseTo(6 * 0.0125, 4);

    app.connect = { status: 424, body: { code: "key-rejected" } };
    await start("openai-live");
    expect(view()).toMatchObject({ phase: "ended", problem: "key-rejected" });
    expect(view().usage).toBeUndefined();

    app.connect = undefined;
    app.hang = true;
    await start("openai-live");
    command({ t: "end" });
    expect(view().usage?.costUsd).toBeCloseTo(0.0125, 4);
  });

  it("Gemini: a sentence longer than 800 ms stays listening, and the model's own transcript is not the person", async () => {
    await start("gemini-live");
    const delta = (transcript_id: string) => say({ event_type: "output.transcript.delta", transcript_id, transcription_type: "interim", text: "wh" });
    await say({ event_type: "output.transcript.start", transcript_id: "m", source: "model" });
    await delta("m");
    expect(view().phase).toBe("idle");
    await say({ event_type: "output.transcript.start", transcript_id: "u", source: "user" });
    for (let i = 0; i < 6; i++) {
      await wait(500);
      await delta("u");
      expect(view().phase).toBe("listening");
    }
    await say({ event_type: "output.transcript.stop", transcript_id: "u" });
    await wait(900);
    expect(view().phase).toBe("thinking");
  });

  it("Gemini: a notice to reconnect opens a new connection, and idle ends thinking", async () => {
    await start("gemini-live");
    await model.hears();
    await model.thinks();
    await say({ event_type: "interaction.status_update", status: "idle" });
    expect(view().phase).toBe("idle");
    await say({ event_type: "interaction.requires_reconnection" });
    expect(view().phase).toBe("reconnecting");
    await wait(1000);
    expect([view().phase, FakePeer.all.length]).toEqual(["idle", 2]);
  });

  it("Gemini: a model that never says it is ready is offline, not a silent conversation", async () => {
    app.provider = "gemini-live";
    model = { ...MODELS["gemini-live"] };
    delete model.hello;
    command({ t: "start", page: PAGE, provider: "gemini-live" });
    await wait(16_000);
    expect(view()).toMatchObject({ phase: "ended", problem: "offline" });
  });

  it("an app from before the choice still talks with GPT Realtime 2.1", async () => {
    app.provider = undefined;
    model = realtime;
    command({ t: "start", page: PAGE, provider: "openai-realtime" });
    await wait(20);
    expect(view().phase).toBe("idle");
  });

  it("a page that could not learn the provider never starts, even when the app answers by now", async () => {
    app.provider = "gemini-live";
    command({ t: "start", page: PAGE });
    await wait(20);
    expect(view()).toMatchObject({ phase: "ended", problem: "unavailable" });
    app.down = true;
    command({ t: "start", page: PAGE });
    await wait(20);
    expect(view()).toMatchObject({ phase: "ended", problem: "app-not-running" });
    expect([grabs, JSON.stringify(app.calls).includes("FIRSTPAGE")]).toEqual([0, false]);
  });
});
