/** The part of Electron's powerMonitor that is needed here. */
export interface PowerEvents {
  on(event: "lock-screen" | "unlock-screen" | "resume", fn: () => void): unknown;
  off(event: "lock-screen" | "unlock-screen" | "resume", fn: () => void): unknown;
}

const EVENTS = ["lock-screen", "unlock-screen", "resume"] as const;

/** Calls `resync` when the screen locks or unlocks or the computer wakes: key releases may have gone to another desktop. Returns the stop function. */
export function resyncOnPower(power: PowerEvents, resync: () => void): () => void {
  for (const e of EVENTS) power.on(e, resync);
  return () => {
    for (const e of EVENTS) power.off(e, resync);
  };
}

/** The part of Electron's powerMonitor that sleep needs. */
export interface SleepEvents {
  on(event: "suspend" | "resume", fn: () => void): unknown;
  off(event: "suspend" | "resume", fn: () => void): unknown;
}

/** Between suspend and resume nothing may try to reopen the microphone: it cannot work then, and the retries only pile up. Returns the stop function. */
export function pauseMicWhileAsleep(power: SleepEvents, mic: { release(): void; reopen(): void }): () => void {
  const pairs = [["suspend", () => mic.release()] as const, ["resume", () => mic.reopen()] as const];
  for (const [e, fn] of pairs) power.on(e, fn);
  return () => {
    for (const [e, fn] of pairs) power.off(e, fn);
  };
}
