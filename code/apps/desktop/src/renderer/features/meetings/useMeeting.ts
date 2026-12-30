import { useSyncExternalStore } from "react";
import type { MeetingState, PerTrack } from "../../../shared/meetings/contract";
import { meetings } from "./api";
import { nextWarnings, type Warning, type Warnings } from "./warnings";

/*
 * One store over the bridge's state events (about 10 a second while recording). `useMeeting` changes only when something other than
 * the levels changes (the time counts in whole seconds), so only `useMeetingLevels`, which the meters use, re-renders on every block.
 */
const NO_LEVELS: PerTrack<number> = { you: 0, others: 0 };
let state: MeetingState = { state: "idle" };
let levels = NO_LEVELS;
let key = "";
const NO_WARNINGS: readonly Warning[] = [];
let warnings: Warnings | null = null;
let loaded = false;
let off: (() => void) | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const stable = (s: MeetingState): MeetingState => (s.state === "recording" ? { ...s, levels: NO_LEVELS, elapsedMs: Math.floor(s.elapsedMs / 1000) * 1000 } : s);

export function takeState(s: MeetingState): void {
  loaded = true;
  levels = s.state === "recording" ? s.levels : NO_LEVELS;
  warnings = nextWarnings(warnings, s, Date.now());
  const next = stable(s);
  const nextKey = JSON.stringify(next);
  if (nextKey !== key) {
    key = nextKey;
    state = next;
  }
  emit();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  if (!off) {
    off = meetings().onState(takeState);
    void meetings().state().then(takeState);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size) {
      off?.();
      off = undefined;
    }
  };
}

export const useMeeting = (): MeetingState => useSyncExternalStore(subscribe, () => state);
/** False until main has answered once: before that, "idle" is only a guess. */
export const useMeetingLoaded = (): boolean => useSyncExternalStore(subscribe, () => loaded);
/** True while a meeting starts or records: nothing is played then. */
export const useRecording = (): boolean => ["starting", "recording"].includes(useMeeting().state);
export const useMeetingLevels = (): PerTrack<number> => useSyncExternalStore(subscribe, () => levels);

/** What is wrong with the running recording, the newest first. */
export const useWarnings = (): readonly Warning[] => useSyncExternalStore(subscribe, () => warnings?.list ?? NO_WARNINGS);

let devices: Partial<PerTrack<string>> | undefined;
/** The device names the start dialog showed; the recording page has the same ones in its tooltips. */
export const rememberDevices = (d: Partial<PerTrack<string>>): void => void (devices = d);
export const recordingDevices = (): Partial<PerTrack<string>> | undefined => devices;

let recordAsked = false;
const recordListeners = new Set<() => void>();

/** "Record a meeting" from a button, the tray panel or the title bar search: the Meetings page opens the start dialog. */
export function requestRecord(asked = true): void {
  recordAsked = asked;
  recordListeners.forEach((l) => l());
}

export function useRecordRequest(): boolean {
  return useSyncExternalStore(
    (l) => {
      recordListeners.add(l);
      return () => void recordListeners.delete(l);
    },
    () => recordAsked,
  );
}
