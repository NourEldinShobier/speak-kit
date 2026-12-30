import { statfs, mkdir } from "node:fs/promises";
import { MEETING_RATE, type Erased, type Meeting, type MeetingFailure, type MeetingState, type MeetingTrack, type PerTrack } from "../../shared/meetings/contract";
import { rmsOf } from "./pcm";
import { createMeetingStore, type MeetingWriter } from "./store";
import { logFailed } from "../log-failed";

export interface CaptureHandlers {
  block(at: number, you: Float32Array, others: Float32Array): void;
  track(track: MeetingTrack, status: "lost" | "reopened"): void;
  died(): void;
  /** The system is shutting down: save now. */
  shutdown?(): void;
}

/** Where the samples come from: the hidden recorder window in the app, a fake in tests. One per recording. */
export interface CaptureSource {
  open(h: CaptureHandlers, only?: MeetingTrack): Promise<{ ok: true; devices?: Partial<PerTrack<string>> | undefined } | { ok: false; reason: MeetingFailure }>;
  /** Hands over the remaining samples, then releases everything. Safe after a failed `open`. */
  close(): Promise<void>;
}

/** What a meeting does to the rest of the app. */
export interface MeetingPorts {
  /** System sound is recorded, so read-aloud must not be playing. */
  pauseReading(): void | Promise<void>;
  /** While true, dictation must not mute other sound: it would silence the call. */
  setDuckingBlocked(blocked: boolean): void;
}

export interface MeetingCaptureOptions {
  dir: string;
  ports: MeetingPorts;
  source: () => CaptureSource;
  now?: () => number;
  freeBytes?: (dir: string) => Promise<number>;
  every?: (ms: number, fn: () => void) => () => void;
  /** Shorter limits, for tests. */
  cap?: { samples: number; warnSamples: number };
}

export interface MeetingCapture {
  state(): MeetingState;
  subscribe(cb: (s: MeetingState) => void): () => void;
  /** Resolves with `recording` or `failed`. Ignored (returns the state) unless idle or failed. */
  start(o: { title: string; only?: MeetingTrack }): Promise<MeetingState>;
  /** Resolves with `idle` (with `saved`) or `failed`. */
  stop(): Promise<MeetingState>;
  get(id: string): Promise<Meeting | undefined>;
  listUnfinished(): Promise<Meeting[]>;
  /** Finished meetings still in the folder: not yet moved into the library. */
  listSaved(): Promise<Meeting[]>;
  recover(id: string): Promise<Meeting | undefined>;
  /** Deletes a meeting from the folder, finished or not: the person asked for it, or the library has it. "no" for a running one, "yes" for one that is not there. */
  discard(id: string): Promise<Erased>;
  /** At launch: deletes what is left of recordings whose deletion could not be finished. */
  clean(): Promise<void>;
  /** The person's own notes, next to the recording. Also while it runs. */
  saveTypedNotes(id: string, text: string): Promise<boolean>;
  typedNotes(id: string): Promise<string>;
  rename(id: string, title: string): Promise<boolean>;
}

const GB = 1024 ** 3;
export const MIN_START_BYTES = 2 * GB;
export const MIN_RUNNING_BYTES = GB / 2;
export const CAP_SAMPLES = 4 * 3600 * MEETING_RATE;
export const CAP_WARN_SAMPLES = (3 * 3600 + 50 * 60) * MEETING_RATE;
const SILENT_SAMPLES = 10 * MEETING_RATE;
/** Below this RMS (about -70 dBFS) a block counts as no sound. System silence is exact zero. */
const SILENT_RMS = 0.0003;
/** Ticks (seconds) without a block before the capture counts as lost. */
const STALL_TICKS = 10;
const SPACE_EVERY_TICKS = 30;
/** Samples waiting for the disk, at most (2 minutes): memory stays flat even when the disk hangs. */
const MAX_PENDING = 120 * MEETING_RATE;

const perTrack = <T>(v: T): PerTrack<T> => ({ you: v, others: v });

interface Run {
  writer: MeetingWriter;
  source: CaptureSource;
  title: string;
  only?: MeetingTrack | undefined;
  written: number;
  pending: number;
  quiet: PerTrack<number>;
  levels: PerTrack<number>;
  lost: PerTrack<boolean>;
  reopened: PerTrack<number>;
  lowSpace: boolean;
  stall: number;
  ticks: number;
  cancelTick?: () => void;
  devices?: Partial<PerTrack<string>> | undefined;
}

const freeOnDisk = async (dir: string) => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

const everyInterval = (ms: number, fn: () => void) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

export function createMeetingCapture({
  dir,
  ports,
  source,
  now = Date.now,
  freeBytes = freeOnDisk,
  every = everyInterval,
  cap = { samples: CAP_SAMPLES, warnSamples: CAP_WARN_SAMPLES },
}: MeetingCaptureOptions): MeetingCapture {
  const store = createMeetingStore(dir);
  const listeners = new Set<(s: MeetingState) => void>();
  let current: MeetingState = { state: "idle" };
  let run: Run | undefined;
  let starting: Promise<MeetingState> | undefined;
  let ending: Promise<MeetingState> | undefined;

  const set = (s: MeetingState) => {
    current = s;
    for (const cb of listeners) cb(s);
    return s;
  };
  const release = () => ports.setDuckingBlocked(false);

  const report = (r: Run) => {
    if (run !== r || ending || current.state === "stopping") return;
    set({
      state: "recording",
      meetingId: r.writer.id,
      title: r.title,
      elapsedMs: Math.round((r.written / MEETING_RATE) * 1000),
      levels: { ...r.levels },
      // a side left out on purpose is not "silent"
      silent: { you: r.only !== "others" && r.quiet.you >= SILENT_SAMPLES, others: r.only !== "you" && r.quiet.others >= SILENT_SAMPLES },
      lost: { ...r.lost },
      reopened: { ...r.reopened },
      capWarning: r.written >= cap.warnSamples,
      lowSpace: r.lowSpace,
      ...(r.devices && { devices: r.devices }),
    });
  };

  function write(r: Run, you: Float32Array, others: Float32Array): void {
    r.written += you.length;
    r.pending += you.length;
    r.writer.append(you, others).then(
      () => (r.pending -= you.length),
      (e: NodeJS.ErrnoException) => void end({ failed: e.code === "ENOSPC" ? "disk-full" : "disk-write" }),
    );
    if (r.pending > MAX_PENDING) void end({ failed: "disk-write" });
  }

  function onBlock(r: Run, at: number, you: Float32Array, others: Float32Array): void {
    if (run !== r) return;
    r.stall = 0;
    // A gap in positions is filled with silence and an overlap dropped, so the files stay on the source's clock.
    for (let gap = Math.min(at, cap.samples) - r.written; gap > 0;) {
      const zeros = new Float32Array(Math.min(gap, MEETING_RATE));
      write(r, zeros, zeros);
      gap -= zeros.length;
      r.quiet.you += zeros.length;
      r.quiet.others += zeros.length;
    }
    const from = Math.max(0, r.written - at);
    const to = Math.min(you.length, from + cap.samples - r.written);
    if (to > from) {
      const blocks: PerTrack<Float32Array> = { you: you.subarray(from, to), others: others.subarray(from, to) };
      for (const t of ["you", "others"] as const) {
        r.levels[t] = rmsOf(blocks[t]);
        r.quiet[t] = r.levels[t] < SILENT_RMS ? r.quiet[t] + blocks[t].length : 0;
      }
      write(r, blocks.you, blocks.others);
    }
    if (r.written >= cap.samples) void end({ endedBy: "cap" });
    else report(r);
  }

  async function tick(r: Run): Promise<void> {
    if (run !== r || ending) return;
    if (++r.stall >= STALL_TICKS) return void end({ failed: "capture-lost" });
    if (++r.ticks % SPACE_EVERY_TICKS !== 0) return;
    const free = await freeBytes(dir).catch(() => Infinity);
    if (free < MIN_RUNNING_BYTES) return void end({ failed: "disk-full" });
    r.lowSpace = free < MIN_START_BYTES;
    report(r);
  }

  /** The one way a recording ends: the source hands over its tail, the files are closed, the app gets its sound back. */
  function end(why: { endedBy?: "user" | "cap"; failed?: MeetingFailure }): Promise<MeetingState> {
    const r = run;
    if (ending || !r) return ending ?? Promise.resolve(current);
    // Deferred, so `ending` is set before anything below can call back into `end`.
    ending = Promise.resolve().then(async () => {
      r.cancelTick?.();
      const meetingId = r.writer.id;
      set({ state: "stopping", meetingId });
      await r.source.close().catch(logFailed("meeting.source-close"));
      run = undefined;
      let meeting: Meeting | undefined;
      let failed = why.failed;
      try {
        // A disk that hangs or refuses leaves the meeting unfinished; recover picks it up.
        if (failed === "disk-write") await r.writer.abandon();
        else meeting = await r.writer.finish();
      } catch {
        failed ??= "disk-write";
      }
      release();
      ending = undefined;
      if (failed || !meeting) return set({ state: "failed", reason: failed ?? "disk-write", meetingId });
      return set({ state: "idle", saved: { meeting, endedBy: why.endedBy ?? "user" } });
    });
    return ending;
  }

  async function begin(title: string, only?: MeetingTrack): Promise<MeetingState> {
    let writer: MeetingWriter | undefined;
    let src: CaptureSource | undefined;
    const fail = async (reason: MeetingFailure) => {
      run = undefined;
      await src?.close().catch(logFailed("meeting.source-close"));
      await writer?.abandon();
      if (writer) await store.remove(writer.id);
      release();
      return set({ state: "failed", reason });
    };
    try {
      await mkdir(dir, { recursive: true });
      if ((await freeBytes(dir)) < MIN_START_BYTES) return set({ state: "failed", reason: "low-space" });
      await ports.pauseReading();
      ports.setDuckingBlocked(true);
      writer = await store.create(title, now());
      src = source();
      const r: Run = {
        writer,
        source: src,
        title,
        only,
        written: 0,
        pending: 0,
        quiet: perTrack(0),
        levels: perTrack(0),
        lost: perTrack(false),
        reopened: perTrack(0),
        lowSpace: false,
        stall: 0,
        ticks: 0,
      };
      let died = false;
      let opened = false;
      run = r;
      const result = await src.open(
        {
          block: (at, you, others) => onBlock(r, at, you, others),
          track: (t, status) => {
            if (run !== r) return;
            r.lost[t] = status === "lost";
            if (status === "reopened") r.reopened[t]++;
            report(r);
          },
          died: () => {
            died = true;
            if (opened && run === r) void end({ failed: "capture-lost" });
          },
          shutdown: () => void (opened && run === r && end({ endedBy: "user" })),
        },
        only,
      );
      if (!result.ok) return await fail(result.reason);
      if (died) return await fail("capture-lost");
      opened = true;
      r.devices = result.devices;
      r.cancelTick = every(1000, () => void tick(r));
      report(r);
      return current;
    } catch {
      return await fail(writer ? "recorder-window" : "disk-write");
    }
  }

  return {
    state: () => current,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    start({ title, only }) {
      if (current.state !== "idle" && current.state !== "failed") return starting ?? Promise.resolve(current);
      set({ state: "starting" });
      starting = begin(title, only).finally(() => (starting = undefined));
      return starting;
    },
    async stop() {
      await starting;
      return end({ endedBy: "user" });
    },
    get: store.get,
    listUnfinished: async () => (await store.listUnfinished()).filter((m) => m.id !== run?.writer.id),
    listSaved: async () => (await store.listSaved()).filter((m) => m.id !== run?.writer.id),
    recover: async (id) => (id === run?.writer.id ? undefined : store.recover(id)),
    saveTypedNotes: store.saveTypedNotes,
    typedNotes: store.typedNotes,
    async rename(id, title) {
      const r = run;
      if (r?.writer.id !== id) return store.rename(id, title);
      await r.writer.rename(title);
      r.title = title;
      report(r);
      return true;
    },
    discard: async (id) => (id === run?.writer.id ? "no" : store.remove(id)),
    clean: store.clean,
  };
}
