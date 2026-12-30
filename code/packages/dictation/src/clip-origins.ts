import type { Clip } from "./types";

/** The app knows a take by the clip object its recorder returned, so a changed copy remembers which one that was. */
export function createClipOrigins() {
  const originals = new WeakMap<Clip, Clip>();
  const original = (clip: Clip): Clip => originals.get(clip) ?? clip;
  const derived = (clip: Clip, changes: Partial<Clip>): Clip => {
    const next = { ...clip, ...changes };
    originals.set(next, original(clip));
    return next;
  };
  return { original, derived };
}
