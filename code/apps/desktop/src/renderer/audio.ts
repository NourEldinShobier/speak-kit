import { bindMediaKeys, showReading } from "./media-session";
import { ChunkPlayer } from "./player";
import { installLogForwarding } from "./log-forward";
import { toStreamOutput } from "./stream-output";

installLogForwarding();

/**
 * The hidden audio page: it owns the audio output of a reading, main sends sentences here and follows the start and end events.
 * The sound goes through an <audio> element (Web Audio alone is not media to Chromium) so that Windows lists the reading in its media controls.
 */
const api = window.speakkit;
const output = new Audio();
let status: Parameters<typeof showReading>[1]["status"] = "idle";

// Opened at once, at the context's own rate (Web Audio resamples each sentence), so the first sentence meets a running output.
const out = toStreamOutput(new AudioContext(), output);
const player = new ChunkPlayer(() => out, {
  started: (epoch, index) => void api.readerStarted(epoch, index),
  done: (epoch, index) => void api.readerDone(epoch, index),
});
api.onUi((e) => {
  if (e.type === "chunk") player.chunk(e.epoch, e.index, e.audio);
  else if (e.type === "player") player[e.op]();
});

bindMediaKeys(navigator.mediaSession, (c) => void api.reader(c), () => status);
api.onState((s) => {
  status = s.reader.status;
  showReading(navigator.mediaSession, s.reader, (m) => new MediaMetadata(m));
});
