import { useEffect, useState } from "react";
import type { MeetingPreview } from "../../../shared/meetings/contract";
import { meetings } from "./api";

/** Opens the devices while `on`, and releases them when the dialog closes. Null until the first answer. */
export function usePreview(on: boolean): MeetingPreview | null {
  const [preview, setPreview] = useState<MeetingPreview | null>(null);
  useEffect(() => {
    if (!on) return;
    const off = meetings().onPreview(setPreview);
    void meetings().preview(true);
    return () => {
      off();
      setPreview(null);
      void meetings().preview(false);
    };
  }, [on]);
  return preview;
}
