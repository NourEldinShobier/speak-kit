import { useEffect, useState } from "react";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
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
    case "not-determined":
      return "prompt";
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
  return devices === "some" ? "granted" : devices === "none" ? "none" : devices === "error" ? "unknown" : "checking";
}

const BARS = 8;
const SILENT_AFTER_MS = 3000;
const SILENT_BELOW = 0.02;

/** A real level reading of the default microphone while `active`: the last bars of RMS level, and `silent` once three seconds passed with nothing heard. `recheck` starts a new reading. */
export function useMicLevel(active: boolean): { levels: number[]; silent: boolean; busy: boolean; recheck(): void } {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [silent, setSilent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!active || !navigator.mediaDevices?.getUserMedia) return;
    let live = true;
    let stop = () => {};
    setSilent(false);
    setBusy(false);
    void navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (stream) => {
        if (!live) return stream.getTracks().forEach((t) => t.stop());
        const ctx = new AudioContext();
        const node = ctx.createAnalyser();
        node.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(node);
        const buf = new Float32Array(node.fftSize);
        const started = Date.now();
        let peak = 0;
        const id = window.setInterval(() => {
          node.getFloatTimeDomainData(buf);
          const rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
          peak = Math.max(peak, rms);
          setLevels((l) => [...l.slice(1), Math.min(1, rms * 6)]);
          setSilent(peak < SILENT_BELOW && Date.now() - started > SILENT_AFTER_MS);
        }, 100);
        stop = () => {
          window.clearInterval(id);
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
        };
      },
      (e: unknown) => {
        console.error("could not read the microphone level", e);
        if (!live) return;
        // The app window may not record (the recorder window does): a refusal there says nothing about the microphone. Only "in use" is a real finding here.
        const name = e instanceof DOMException ? e.name : "";
        if (name === "NotReadableError" || name === "TrackStartError") setBusy(true);
        else if (name !== "NotAllowedError" && name !== "SecurityError") setSilent(true);
      },
    );
    return () => {
      live = false;
      stop();
    };
  }, [active, run]);
  return { levels, silent, busy, recheck: () => setRun((n) => n + 1) };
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
