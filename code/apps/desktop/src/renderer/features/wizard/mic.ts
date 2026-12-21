import { useEffect, useState } from "react";

export type Mic = "granted" | "denied" | "prompt" | "unknown";

/** The microphone permission, read when the step opens and again when the window gets focus (after a system setting changed), never on a timer. */
export function useMic(): Mic {
  const [state, setState] = useState<Mic>("unknown");
  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const p = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (live) setState(p.state);
      } catch {
        // a window that cannot tell reports "unknown": the microphone window reports a real refusal itself
        if (live) setState("unknown");
      }
    };
    void read();
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, []);
  return state;
}
