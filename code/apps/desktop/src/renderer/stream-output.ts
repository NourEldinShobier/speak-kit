import type { AudioLike } from "./player";

/**
 * Sends a Web Audio context to an <audio> element through a media stream and starts the element now, before the first sentence, so the first
 * sentence is not delayed. Pausing suspends the context; the element keeps playing silence, and the media session shows the paused state.
 */
export function toStreamOutput(ctx: AudioContext, output: HTMLAudioElement): AudioLike {
  const destination = ctx.createMediaStreamDestination();
  output.srcObject = destination.stream;
  output.play().catch((e: unknown) => console.error("the audio output did not start", e));
  // The cast: the real nodes are wider than the slice of them the player uses.
  return {
    get currentTime() {
      return ctx.currentTime;
    },
    destination,
    createBuffer: (channels: number, length: number, rate: number) => ctx.createBuffer(channels, length, rate),
    createBufferSource: () => ctx.createBufferSource(),
    suspend: () => ctx.suspend(),
    resume: () => ctx.resume(),
  } as unknown as AudioLike;
}
