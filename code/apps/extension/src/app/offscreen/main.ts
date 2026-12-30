import { ignore } from "../../shared/ignore";
import { DEFAULT_PORT, DEFAULT_VOICE, SAMPLE_RATE, parseHealth } from "@speakkit/protocol";
import { createEngineClient } from "../../features/connection";
import { IDLE_CLOSE_MS, Player, soundTouchStretch } from "@speakkit/player";
import type { FromOffscreen, ToOffscreen } from "../../shared/internal";
import { withDeadline } from "./deadline";

/** The conversation's document (offscreen.html?voice) holds the microphone and the model's voice, not the player: it reports no player state, so a paused read-aloud stays paused. */
const voiceOnly = location.search === "?voice";
const testHook = __TEST__ || safeStorage("speakkit.test") !== null;
const fastIdle = __TEST__ ? Number(safeStorage("speakkit.idleclose")) || 0 : 0;

function safeStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const post = (m: FromOffscreen) => {
  chrome.runtime.sendMessage(m).catch(ignore); // the worker is asleep or restarting; it reads the state again on wake
};

let cfg = { port: DEFAULT_PORT, token: "" };
const timedFetch = withDeadline((i, init) => fetch(i, init));
const engine = createEngineClient({ fetch: timedFetch, port: async () => cfg.port, token: async () => cfg.token });

const player = new Player(
  {
    // AudioContext is created on the first play, suspended while paused and closed when playback stops (see Player).
    createContext: () => new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "playback" }) as never,
    fetch: timedFetch,
    emitState: (state) => post({ from: "offscreen", kind: "state", state }),
    emitSentence: (start, tabId) => post({ from: "offscreen", kind: "sentence-start", start, ...(tabId === undefined ? {} : { tabId }) }),
    emitQueue: (queue) => post({ from: "offscreen", kind: "queue", queue }),
    stretch: soundTouchStretch(),
    // Tests can shorten the 60 s idle close (localStorage speakkit.idleclose, in ms).
    ...(fastIdle ? { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms === IDLE_CLOSE_MS ? fastIdle : ms) } : {}),
    hold: (ms) => void engine.hold(ms),
    engineState: async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${cfg.port}/v1/health`, { signal: AbortSignal.timeout(2000) });
        return parseHealth(await r.json())?.engine.state;
      } catch {
        return undefined;
      }
    },
    // 60 s after playback stopped the worker closes this document; the next play creates it again.
    onIdle: () => post({ from: "offscreen", kind: "idle" }),
  },
  { port: DEFAULT_PORT, token: "", voice: DEFAULT_VOICE, speed: 1.2, pause: "short" },
  testHook,
);

// The document is closing (the worker closed it, or the browser did): release the audio context, the timers and the model hold.
let voiceModule: typeof import("./voice") | undefined;
addEventListener("pagehide", () => {
  player.dispose();
  voiceModule?.endVoice(); // releases the microphone and the peer connection
});

/** Who may command this document: the extension's own service worker and, for the microphone's answer, its permission page. A content script never (its url is the web page's). The permission page is a window, so a tab does not rule a sender out. */
function trusted(sender: chrome.runtime.MessageSender, msg: ToOffscreen): boolean {
  if (!sender.id || sender.id !== chrome.runtime.id) return false; // a content script has the extension's id too: its url, a web page's, is what tells it apart
  if (sender.url === chrome.runtime.getURL("background.js")) return true;
  return "voice" in msg && msg.voice.t === "mic" && !!sender.url?.startsWith(chrome.runtime.getURL("mic.html")); // the permission page answers for the session that opened it
}

chrome.runtime.onMessage.addListener((msg: ToOffscreen, sender, sendResponse) => {
  if (!msg || msg.to !== "offscreen" || !trusted(sender, msg)) return false;
  if ("voice" in msg) {
    void import("./voice").then((v) => (voiceModule = v).onVoice(msg)); // loaded on the first conversation
    return false;
  }
  if ("autoPlay" in msg) {
    player.autoPlay = msg.autoPlay;
    return false;
  }
  if ("query" in msg) {
    if (!voiceOnly) sendResponse(msg.query === "state" ? player.state() : player.queueItems());
    return false;
  }
  cfg = { port: msg.cfg.port, token: msg.cfg.token };
  player.command(msg.command, msg.cfg);
  return false;
});

if (testHook) {
  Object.defineProperty(window, "__speakkit", {
    value: {
      get state() {
        return player.state();
      },
      get framesReceived() {
        return player.probe.framesReceived;
      },
      get scheduledMs() {
        return player.probe.scheduledMs;
      },
      rms: () => player.probe.rms(),
      wave: () => player.probe.waveform(),
      get maxLateMs() {
        return player.probe.maxLateMs;
      },
      get retainedBytes() {
        return player.probe.retainedBytes();
      },
      get rate() {
        return player.probe.lastRate;
      },
      get ctxTime() {
        return player.probe.audioClock().time;
      },
      get ctxState() {
        return player.probe.audioClock().state;
      },
    },
  });
}

if (!voiceOnly) post({ from: "offscreen", kind: "state", state: player.state() });
