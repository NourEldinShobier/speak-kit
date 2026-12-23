import { useEffect, useState } from "react";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
import { dictation } from "../dictation";
import { watchMeter } from "../dictation/meter-watch";
import { usePermissions } from "../dictation/usePermissions";

export type Mic = "granted" | "denied" | "prompt" | "unknown" | "checking" | "none" | "silent" | "busy";

/** The system's own answer (the main-process permission service) as a setup state. The app window cannot ask the browser: its permission handlers deny everything, so `navigator.permissions` always says "denied". */
export function micFromStatus(s: PermissionsStatus | null): Mic {
  if (!s) return "checking";
  switch (s.states.microphone) {
    case "granted":
      return "granted";
    case "denied":
    case "restricted":
      return "denied";
    case "not-asked":
      return "prompt";
    case "no-device":
      return "none";
    case "device-busy":
      return "busy";
    default:
      return "unknown"; // "unknown" or "not-needed": never shown as blocked
  }
}

type Devices = "checking" | "some" | "none" | "error";

/** The microphone state: the permission from the main process (pushed again on every window focus) plus the audio device list, read when the step opens, on focus and when a device is plugged in or out, never on a timer. */
export function useMic(): Mic {
  const status = usePermissions();
  const [devices, setDevices] = useState<Devices>("checking");
  useEffect(() => {
    let live = true;
    let latest = 0; // overlapping reads can finish out of order: only the newest may set state
    const read = async () => {
      const mine = ++latest;
      const apply = (d: Devices) => live && mine === latest && setDevices(d);
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        apply(all.some((d) => d.kind === "audioinput") ? "some" : "none");
      } catch (e) {
        console.error("could not list audio devices", e);
        apply("error");
      }
    };
    void read();
    window.addEventListener("focus", read);
    navigator.mediaDevices?.addEventListener?.("devicechange", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
      navigator.mediaDevices?.removeEventListener?.("devicechange", read);
    };
  }, []);
  const perm = typeof window !== "undefined" && window.speakkitPermissions ? micFromStatus(status) : "unknown";
  if (perm !== "granted") return perm;
  if (devices === "some") return "granted";
  if (devices === "none") return "none";
  return devices === "error" ? "unknown" : "checking";
}

const BARS = 8;
const SILENT_AFTER_MS = 3000;
const SILENT_BELOW = 0.02;

/**
 * The level of the default microphone while `active`, read from the hidden microphone window (the app window itself may not record: its
 * permission handlers refuse everything). With dictation off the main process opens that window for the meter alone (on macOS only once the microphone is allowed). The meter, and so the microphone, is on only on the step that shows it, while the window is visible and focused, and is
 * let go on leaving. `silent` is true once three seconds of readings found nothing; with no readings at all nothing is claimed.
 */
export function useMicLevel(active: boolean): { levels: number[]; silent: boolean; recheck(): void } {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [silent, setSilent] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!active) return;
    setSilent(false);
    const started = Date.now();
    let peak = 0;
    let heard = false;
    const off = dictation.onMicLevel((n) => {
      heard = true;
      peak = Math.max(peak, n);
      setLevels((l) => [...l.slice(1), Math.min(1, n)]);
      setSilent(peak < SILENT_BELOW && Date.now() - started > SILENT_AFTER_MS);
    });
    const timer = window.setTimeout(() => heard && peak < SILENT_BELOW && setSilent(true), SILENT_AFTER_MS + 100);
    const stop = watchMeter(dictation, document, window);
    return () => {
      off();
      stop();
      window.clearTimeout(timer);
      setLevels(Array(BARS).fill(0));
    };
  }, [active, run]);
  return { levels, silent, recheck: () => setRun((n) => n + 1) };
}

/** The one place setup picks words and the action by operating system: Windows has no per-app prompt (only the privacy page), macOS asks first and then points to System Settings. */
export function micCopy(platform: PermissionsStatus["platform"] | undefined) {
  const mac = platform === "darwin";
  return {
    denied: mac ? "setup.micDeniedMac" : "setup.micDenied",
    blockedBody: mac ? "setup.micBlockedBodyMac" : "setup.micBlockedBody",
    canAsk: mac, // "prompt" is a macOS state; on other systems it is never shown
  } as const;
}
