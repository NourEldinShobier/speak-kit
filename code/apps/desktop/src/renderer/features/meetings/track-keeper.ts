/** Keeps one track open: when it ends or its device changes it is opened again, with growing waits, for as long as the recording lasts. */
export interface OpenTrack {
  onEnded(cb: () => void): void;
  /** Disconnects and stops the track. Does not call `onEnded`. */
  close(): void;
}

export interface TrackKeeperOptions {
  /** Opens the device and connects it to the recording. */
  open(): Promise<OpenTrack>;
  onStatus(status: "lost" | "reopened"): void;
  after?: (ms: number, fn: () => void) => () => void;
}

export const RETRY_MS = [250, 500, 1000, 2000, 5000];

const later = (ms: number, fn: () => void) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

interface Keeper extends Required<TrackKeeperOptions> {
  track: OpenTrack | undefined;
  cancel: (() => void) | undefined;
  busy: boolean;
  again: boolean;
  stopped: boolean;
  lost: boolean;
  tries: number;
}

function adopt(k: Keeper, next: OpenTrack): void {
  k.track = next;
  next.onEnded(() => {
    if (k.track !== next || k.stopped) return;
    k.track = undefined;
    next.close();
    k.lost = true;
    k.onStatus("lost");
    void reopen(k);
  });
}

async function attempt(k: Keeper): Promise<void> {
  k.cancel?.();
  k.cancel = undefined;
  k.busy = true;
  k.again = false;
  try {
    const next = await k.open();
    if (k.stopped) return next.close();
    k.track?.close();
    adopt(k, next);
    k.tries = 0;
    k.lost = false;
    k.onStatus("reopened");
  } catch {
    if (k.stopped) return;
    // A device change with the old track still running keeps the old one.
    if (!k.track) {
      if (!k.lost) k.onStatus("lost");
      k.lost = true;
      k.cancel = k.after(RETRY_MS[Math.min(k.tries++, RETRY_MS.length - 1)]!, () => void attempt(k));
    }
  } finally {
    k.busy = false;
    if (k.again && !k.stopped) void attempt(k);
  }
}

function reopen(k: Keeper): Promise<void> {
  if (k.stopped) return Promise.resolve();
  if (k.busy) {
    k.again = true;
    return Promise.resolve();
  }
  return attempt(k);
}

export function createTrackKeeper({ open, onStatus, after = later }: TrackKeeperOptions) {
  const k: Keeper = { open, onStatus, after, track: undefined, cancel: undefined, busy: false, again: false, stopped: false, lost: false, tries: 0 };

  return {
    /** The first open: an error goes to the caller, and nothing is retried. */
    async start(): Promise<void> {
      k.busy = true;
      try {
        const first = await k.open();
        if (k.stopped) return first.close();
        adopt(k, first);
      } finally {
        k.busy = false;
      }
    },
    reopen: () => reopen(k),
    stop(): void {
      k.stopped = true;
      k.cancel?.();
      k.track?.close();
      k.track = undefined;
    },
  };
}
