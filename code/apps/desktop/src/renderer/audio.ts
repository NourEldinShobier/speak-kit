import { bindMediaKeys, showReading } from "./media-session";
import { ChunkPlayer, type AudioLike } from "./player";
import { installLogForwarding } from "./log-forward";
import { sessionAnchor } from "./session-anchor";

installLogForwarding();

/**
 * The hidden audio page: it owns the audio output of a reading, main sends sentences here and follows the start and end events.
 * The sound goes straight to the output through Web Audio; a silent looping <audio> element stands for the reading so that Windows lists it in its media controls.
 */
const api = window.speakkit;
const anchor = sessionAnchor(new Audio());
let status: Parameters<typeof showReading>[1]["status"] = "idle";

// Opened at once, at the context's own rate (Web Audio resamples each sentence), so the first sentence meets a running output.
const ctx = new AudioContext();
// The cast: the real nodes are wider than the slice of them the player uses.
const player = new ChunkPlayer(() => ctx as unknown as AudioLike, {
  started: (epoch, index) => void api.readerStarted(epoch, index),
  done: (epoch, index) => void api.readerDone(epoch, index),
});
api.onUi((e) => {
  if (e.type === "chunk") player.chunk(e.epoch, e.index, e.audio);
  else if (e.type === "player") player[e.op]();
});

bindMediaKeys(
  navigator.mediaSession,
  (c) => void api.reader(c),
  () => status,
);
api.onState((s) => {
  status = s.reader.status;
  anchor(status === "playing" || status === "preparing");
  showReading(navigator.mediaSession, s.reader, (m) => new MediaMetadata(m));
});
