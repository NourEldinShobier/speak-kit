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

export function createTrackKeeper({ open, onStatus, after = later }: TrackKeeperOptions) {
  let track: OpenTrack | undefined;
  let cancel: (() => void) | undefined;
  let busy = false;
  let again = false;
  let stopped = false;
  let lost = false;
  let tries = 0;

  function adopt(next: OpenTrack): void {
    track = next;
    next.onEnded(() => {
      if (track !== next || stopped) return;
      track = undefined;
      next.close();
      lost = true;
      onStatus("lost");
      void reopen();
    });
  }

  async function attempt(): Promise<void> {
    cancel?.();
    cancel = undefined;
    busy = true;
    again = false;
    try {
      const next = await open();
      if (stopped) return next.close();
      track?.close();
      adopt(next);
      tries = 0;
      lost = false;
      onStatus("reopened");
    } catch {
      if (stopped) return;
      // A device change with the old track still running keeps the old one.
      if (!track) {
        if (!lost) onStatus("lost");
        lost = true;
        cancel = after(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]!, () => void attempt());
      }
    } finally {
      busy = false;
      if (again && !stopped) void attempt();
    }
  }

  function reopen(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (busy) {
      again = true;
      return Promise.resolve();
    }
    return attempt();
  }

  return {
    /** The first open: an error goes to the caller, and nothing is retried. */
    async start(): Promise<void> {
      busy = true;
      try {
        const first = await open();
        if (stopped) return first.close();
        adopt(first);
      } finally {
        busy = false;
      }
    },
    reopen,
    stop(): void {
      stopped = true;
      cancel?.();
      track?.close();
      track = undefined;
    },
  };
}
