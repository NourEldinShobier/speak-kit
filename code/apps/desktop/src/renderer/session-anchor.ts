import { report } from "./log-forward";
/**
 * Windows lists a page in its media controls only for an <audio> element with a finite length; a media stream is a live source and is skipped.
 * So the element plays one second of silence on a loop, only to stand for the reading: it plays and pauses with it (Windows shows the element's state,
 * not mediaSession.playbackState). The sound itself goes straight through Web Audio.
 */
const SECONDS = 1;
const RATE = 8000;

/** A WAV file of silence: 8-bit mono PCM, where 128 is zero. */
export function silentWav(): Uint8Array<ArrayBuffer> {
  const n = SECONDS * RATE;
  const out = new Uint8Array(44 + n);
  const dv = new DataView(out.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  tag(0, "RIFF");
  dv.setUint32(4, 36 + n, true);
  tag(8, "WAVEfmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, RATE, true);
  dv.setUint32(28, RATE, true); // bytes per second
  dv.setUint16(32, 1, true);
  dv.setUint16(34, 8, true);
  tag(36, "data");
  dv.setUint32(40, n, true);
  out.fill(128, 44);
  return out;
}

/** Returns what to call when the reading plays (true) or stops playing (false). */
export function sessionAnchor(el: HTMLAudioElement, url: string = URL.createObjectURL(new Blob([silentWav()], { type: "audio/wav" }))): (playing: boolean) => void {
  el.src = url;
  el.loop = true;
  return (playing) => {
    if (!playing) el.pause();
    else el.play().catch((e: unknown) => report("error", e, { source: "media session element" }));
  };
}
