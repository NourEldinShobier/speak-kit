import type { DictationDeps } from "../types";
import { TAIL_MIN_MS, tailDone } from "./policy";

const TAIL_POLL_MS = 50;

/** Runs the calls given to it one after another, in the order they were made. */
export function createSerial() {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const result = queue.then(fn);
    queue = result.then(
      () => undefined,
      () => undefined, // this step failed; the next one still runs, and its caller sees the rejection through `result`
    );
    return result;
  };
}

/** Waits the minimum tail, then a little longer (up to the cap) while the person is still speaking. */
export async function waitForTail(clock: DictationDeps["clock"], recorder: DictationDeps["recorder"]): Promise<void> {
  const from = clock.now();
  const wait = (ms: number) => new Promise<void>((resolve) => clock.after(ms, resolve));
  await wait(TAIL_MIN_MS);
  while (!tailDone(clock.now() - from, recorder.speaking?.())) await wait(TAIL_POLL_MS);
}
