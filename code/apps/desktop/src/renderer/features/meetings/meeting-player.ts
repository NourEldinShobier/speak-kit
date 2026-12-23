const RATE = 16_000;
/** `audioChunk` answers with this much, or less at the end of the recording. */
const CHUNK_SEC = 30;
/** The next chunk is fetched when this much sound is left, so there is no gap between two. */
const AHEAD_SEC = 8;
const TICK_MS = 200;

export interface PlaybackPorts {
  chunk(fromSec: number): Promise<Int16Array | null>;
  /** Several times a second: the place in the recording that is heard now. */
  onTime(sec: number): void;
  /** The recording ended, or its audio is gone. Not called after `stop`. */
  onEnd(): void;
}

function buffer(ctx: AudioContext, pcm: Int16Array): AudioBuffer {
  const buf = ctx.createBuffer(1, pcm.length, RATE);
  const out = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i]! / 32768;
  return buf;
}

/** Plays a meeting's audio from a second on, a chunk at a time, so hours never sit in memory. Returns `stop`, which also lets go of the audio device. */
export function startPlayback(fromSec: number, { chunk, onTime, onEnd }: PlaybackPorts, ctx: AudioContext = new AudioContext({ sampleRate: RATE })): () => void {
  /** Scheduled chunks: when each starts on the context's clock, and its place in the recording. */
  const pieces: { at: number; sec: number }[] = [];
  let next = fromSec;
  let until = 0;
  let loading = false;
  let last = false;
  let over = false;

  function stop() {
    if (over) return;
    over = true;
    clearInterval(timer);
    void ctx.close();
  }

  async function load() {
    loading = true;
    const pcm = await chunk(next).catch(() => {
      // A part that cannot be read ends the playback here, like the end of the recording.
    });
    loading = false;
    if (over) return;
    if (pcm?.length) {
      const source = ctx.createBufferSource();
      source.buffer = buffer(ctx, pcm);
      source.connect(ctx.destination);
      const at = Math.max(until, ctx.currentTime + 0.05);
      source.start(at);
      pieces.push({ at, sec: next });
      until = at + pcm.length / RATE;
      next += pcm.length / RATE;
    }
    last = (pcm?.length ?? 0) < CHUNK_SEC * RATE;
    tick();
  }

  function tick() {
    if (over) return;
    const now = ctx.currentTime;
    while (pieces[1] && pieces[1].at <= now) pieces.shift();
    const piece = pieces[0];
    if (piece) onTime(Math.min(next, piece.sec + Math.max(0, now - piece.at)));
    if (last && now >= until) {
      stop();
      onEnd();
    } else if (!last && !loading && until - now < AHEAD_SEC) void load();
  }

  const timer = setInterval(tick, TICK_MS);
  void ctx.resume();
  tick();
  return stop;
}
