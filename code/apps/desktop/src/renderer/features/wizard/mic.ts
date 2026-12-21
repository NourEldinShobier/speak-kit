import { useEffect, useState } from "react";

export type Mic = "granted" | "denied" | "prompt" | "unknown" | "checking" | "none" | "silent";

/** The microphone permission and device list, read when the step opens, when the window gets focus (a system setting changed) and when a device is plugged in or out, never on a timer. */
export function useMic(): Mic {
  const [state, setState] = useState<Mic>("checking");
  useEffect(() => {
    let live = true;
    let latest = 0; // overlapping reads can finish out of order: only the newest may set state
    const read = async () => {
      const mine = ++latest;
      const apply = (m: Mic) => live && mine === latest && setState(m);
      try {
        const p = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (p.state !== "granted") return apply(p.state);
        let devices: MediaDeviceInfo[] = [];
        try {
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch (e) {
          console.error("could not list audio devices", e);
          return apply("unknown");
        }
        apply(devices.some((d) => d.kind === "audioinput") ? "granted" : "none");
      } catch {
        // a window that cannot tell reports "unknown": the microphone window reports a real refusal itself
        apply("unknown");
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
  return state;
}

const BARS = 8;
const SILENT_AFTER_MS = 3000;
const SILENT_BELOW = 0.02;

/** A real level reading of the default microphone while `active`: the last bars of RMS level, and `silent` once three seconds passed with nothing heard. `recheck` starts a new reading. */
export function useMicLevel(active: boolean): { levels: number[]; silent: boolean; recheck(): void } {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [silent, setSilent] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!active || !navigator.mediaDevices?.getUserMedia) return;
    let live = true;
    let stop = () => {};
    setSilent(false);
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
        if (live) setSilent(true); // nothing can be heard when the stream cannot open
      },
    );
    return () => {
      live = false;
      stop();
    };
  }, [active, run]);
  return { levels, silent, recheck: () => setRun((n) => n + 1) };
}
