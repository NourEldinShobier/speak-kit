import { mkdir } from "node:fs/promises";
import { MEETING_RATE, type Meeting, type MeetingFailure, type MeetingState, type MeetingTrack, type PerTrack } from "../../shared/meetings/contract";
import { rmsOf } from "./pcm";
import type { MeetingStore, MeetingWriter } from "./store";
import { logFailed } from "../log-failed";
import {
  MAX_PENDING,
  MIN_RUNNING_BYTES,
  MIN_START_BYTES,
  SILENT_RMS,
  SILENT_SAMPLES,
  SPACE_EVERY_TICKS,
  STALL_TICKS,
  type CaptureHandlers,
  type CaptureSource,
  type MeetingCaptureOptions,
} from "./capture-types";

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

/** One capture: what it was made with, and where it stands. */
export interface Core extends Required<MeetingCaptureOptions> {
  store: MeetingStore;
  listeners: Set<(s: MeetingState) => void>;
  current: MeetingState;
  run?: Run | undefined;
  starting?: Promise<MeetingState> | undefined;
  ending?: Promise<MeetingState> | undefined;
}

export const set = (c: Core, s: MeetingState) => {
  c.current = s;
  for (const cb of c.listeners) cb(s);
  return s;
};
const release = (c: Core) => c.ports.setDuckingBlocked(false);

export const report = (c: Core, r: Run) => {
  if (c.run !== r || c.ending || c.current.state === "stopping") return;
  set(c, {
    state: "recording",
    meetingId: r.writer.id,
    title: r.title,
    elapsedMs: Math.round((r.written / MEETING_RATE) * 1000),
    levels: { ...r.levels },
    // a side left out on purpose is not "silent"
    silent: { you: r.only !== "others" && r.quiet.you >= SILENT_SAMPLES, others: r.only !== "you" && r.quiet.others >= SILENT_SAMPLES },
    lost: { ...r.lost },
    reopened: { ...r.reopened },
    capWarning: r.written >= c.cap.warnSamples,
    lowSpace: r.lowSpace,
    ...(r.devices && { devices: r.devices }),
  });
};

function write(c: Core, r: Run, { you, others }: PerTrack<Float32Array>): void {
  r.written += you.length;
  r.pending += you.length;
  r.writer.append(you, others).then(
    () => (r.pending -= you.length),
    (e: NodeJS.ErrnoException) => void end(c, { failed: e.code === "ENOSPC" ? "disk-full" : "disk-write" }),
  );
  if (r.pending > MAX_PENDING) void end(c, { failed: "disk-write" });
}

/** A gap in positions is filled with silence and an overlap dropped, so the files stay on the source's clock. */
function fillGap(c: Core, r: Run, at: number): void {
  for (let gap = Math.min(at, c.cap.samples) - r.written; gap > 0;) {
    const zeros = new Float32Array(Math.min(gap, MEETING_RATE));
    write(c, r, perTrack(zeros));
    gap -= zeros.length;
    r.quiet.you += zeros.length;
    r.quiet.others += zeros.length;
  }
}

function onBlock(c: Core, r: Run, { at, you, others }: PerTrack<Float32Array> & { at: number }): void {
  if (c.run !== r) return;
  r.stall = 0;
  fillGap(c, r, at);
  const from = Math.max(0, r.written - at);
  const to = Math.min(you.length, from + c.cap.samples - r.written);
  if (to > from) {
    const blocks: PerTrack<Float32Array> = { you: you.subarray(from, to), others: others.subarray(from, to) };
    for (const t of ["you", "others"] as const) {
      r.levels[t] = rmsOf(blocks[t]);
      r.quiet[t] = r.levels[t] < SILENT_RMS ? r.quiet[t] + blocks[t].length : 0;
    }
    write(c, r, blocks);
  }
  if (r.written >= c.cap.samples) void end(c, { endedBy: "cap" });
  else report(c, r);
}

async function tick(c: Core, r: Run): Promise<void> {
  if (c.run !== r || c.ending) return;
  if (++r.stall >= STALL_TICKS) return void end(c, { failed: "capture-lost" });
  if (++r.ticks % SPACE_EVERY_TICKS !== 0) return;
  const free = await c.freeBytes(c.dir).catch(() => Infinity);
  if (free < MIN_RUNNING_BYTES) return void end(c, { failed: "disk-full" });
  r.lowSpace = free < MIN_START_BYTES;
  report(c, r);
}

interface Why {
  endedBy?: "user" | "cap";
  failed?: MeetingFailure;
}

/** The one way a recording ends: the source hands over its tail, the files are closed, the app gets its sound back. */
export function end(c: Core, why: Why): Promise<MeetingState> {
  const r = c.run;
  if (c.ending || !r) return c.ending ?? Promise.resolve(c.current);
  // Deferred, so `ending` is set before anything below can call back into `end`.
  c.ending = Promise.resolve().then(() => close(c, r, why));
  return c.ending;
}

async function close(c: Core, r: Run, why: Why): Promise<MeetingState> {
  r.cancelTick?.();
  const meetingId = r.writer.id;
  set(c, { state: "stopping", meetingId });
  await r.source.close().catch(logFailed("meeting.source-close"));
  c.run = undefined;
  let meeting: Meeting | undefined;
  let failed = why.failed;
  try {
    // A disk that hangs or refuses leaves the meeting unfinished; recover picks it up.
    if (failed === "disk-write") await r.writer.abandon();
    else meeting = await r.writer.finish();
  } catch {
    failed ??= "disk-write";
  }
  release(c);
  c.ending = undefined;
  if (failed || !meeting) return set(c, { state: "failed", reason: failed ?? "disk-write", meetingId });
  return set(c, { state: "idle", saved: { meeting, endedBy: why.endedBy ?? "user" } });
}

const newRun = (writer: MeetingWriter, source: CaptureSource, { title, only }: { title: string; only?: MeetingTrack | undefined }): Run => ({
  writer,
  source,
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
});

/** What the source tells a run. `flags` keeps what happened before the source was open. */
const handlersFor = (c: Core, r: Run, flags: { died: boolean; opened: boolean }): CaptureHandlers => ({
  block: (at, you, others) => onBlock(c, r, { at, you, others }),
  track: (t, status) => {
    if (c.run !== r) return;
    r.lost[t] = status === "lost";
    if (status === "reopened") r.reopened[t]++;
    report(c, r);
  },
  died: () => {
    flags.died = true;
    if (flags.opened && c.run === r) void end(c, { failed: "capture-lost" });
  },
  shutdown: () => void (flags.opened && c.run === r && end(c, { endedBy: "user" })),
});

export async function begin(c: Core, title: string, only?: MeetingTrack): Promise<MeetingState> {
  let writer: MeetingWriter | undefined;
  let src: CaptureSource | undefined;
  const fail = async (reason: MeetingFailure) => {
    c.run = undefined;
    await src?.close().catch(logFailed("meeting.source-close"));
    await writer?.abandon();
    if (writer) await c.store.remove(writer.id);
    release(c);
    return set(c, { state: "failed", reason });
  };
  try {
    await mkdir(c.dir, { recursive: true });
    if ((await c.freeBytes(c.dir)) < MIN_START_BYTES) return set(c, { state: "failed", reason: "low-space" });
    await c.ports.pauseReading();
    c.ports.setDuckingBlocked(true);
    writer = await c.store.create(title, c.now());
    src = c.source();
    const r = newRun(writer, src, { title, only });
    const flags = { died: false, opened: false };
    c.run = r;
    const result = await src.open(handlersFor(c, r, flags), only);
    if (!result.ok) return await fail(result.reason);
    if (flags.died) return await fail("capture-lost");
    flags.opened = true;
    r.devices = result.devices;
    r.cancelTick = c.every(1000, () => void tick(c, r));
    report(c, r);
    return c.current;
  } catch {
    return await fail(writer ? "recorder-window" : "disk-write");
  }
}
