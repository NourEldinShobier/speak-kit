import { MEETING_RATE } from "../../shared/meetings/contract";
import type { CaptureSource } from "./capture";

/** Seconds of "others" alone, then of "you" alone, so the two sides never overlap. */
const TURN_SEC = 20;

/** End-to-end runs only: hands over 40 s of made-up speech at once (first the others, then you), then keeps sending silence as a live page would. */
export function createFakeSource(): CaptureSource {
  let timer: NodeJS.Timeout | undefined;
  return {
    async open(h) {
      let at = 0;
      const send = (samples: number, you: number, others: number) => {
        const tone = (level: number) => Float32Array.from({ length: samples }, (_, i) => level * Math.sin((2 * Math.PI * 440 * i) / MEETING_RATE));
        h.block(at, tone(you), tone(others));
        at += samples;
      };
      for (let s = 0; s < 2 * TURN_SEC; s++) send(MEETING_RATE, s < TURN_SEC ? 0 : 0.3, s < TURN_SEC ? 0.3 : 0);
      const silentSecond = () => send(MEETING_RATE, 0, 0);
      timer = setInterval(silentSecond, 1000);
      return { ok: true };
    },
    close: async () => clearInterval(timer),
  };
}
