import { useSyncExternalStore } from "react";
import type { MeetingState, PerTrack } from "../../../shared/meetings/contract";
import { meetings } from "./api";

/*
 * One store over the bridge's state events (about 10 a second while recording). `useMeeting` changes only when something other than
 * the levels changes (the time counts in whole seconds), so only `useMeetingLevels`, which the meters use, re-renders on every block.
 */
const NO_LEVELS: PerTrack<number> = { you: 0, others: 0 };
let state: MeetingState = { state: "idle" };
let levels = NO_LEVELS;
let key = "";
let popover = false;
let off: (() => void) | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const stable = (s: MeetingState): MeetingState => (s.state === "recording" ? { ...s, levels: NO_LEVELS, elapsedMs: Math.floor(s.elapsedMs / 1000) * 1000 } : s);

export function takeState(s: MeetingState): void {
  levels = s.state === "recording" ? s.levels : NO_LEVELS;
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
/** True while a meeting starts or records: nothing is played then. */
export const useRecording = (): boolean => ["starting", "recording"].includes(useMeeting().state);
export const useMeetingLevels = (): PerTrack<number> => useSyncExternalStore(subscribe, () => levels);

/** The recording popover opens from the chip and from "Show recording". */
export const usePopoverOpen = (): boolean => useSyncExternalStore(subscribe, () => popover);
export function setPopoverOpen(open: boolean): void {
  popover = open;
  emit();
}

let devices: Partial<PerTrack<string>> | undefined;
/** The device names the start dialog showed; the recording popover shows the same ones. */
export const rememberDevices = (d: Partial<PerTrack<string>>): void => void (devices = d);
export const recordingDevices = (): Partial<PerTrack<string>> | undefined => devices;

let requested: string | null = null;
const requestListeners = new Set<() => void>();

/** Asks the Library to show this meeting's text; "" asks for the list. */
export function requestMeeting(id: string | null): void {
  requested = id;
  requestListeners.forEach((l) => l());
}

export function useRequestedMeeting(): string | null {
  return useSyncExternalStore(
    (l) => {
      requestListeners.add(l);
      return () => void requestListeners.delete(l);
    },
    () => requested,
  );
}

let recordAsked = false;
const recordListeners = new Set<() => void>();

/** The tray panel asked for a recording: the Library button opens the start dialog. */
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
