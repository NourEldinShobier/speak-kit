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
