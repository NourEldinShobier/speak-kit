import type { PermissionState } from "./../permissions/channels";

/** What the Privacy page shows for the microphone: the one permission service's state. */
export type MicAccess = PermissionState;

/** The string-table key of what the Privacy page says for each microphone state. */
export const MIC_ACCESS_KEY = {
  granted: "st.micAccess.granted",
  denied: "st.micAccess.denied",
  "not-asked": "st.micAccess.notAsked",
  restricted: "st.micAccess.restricted",
  "no-device": "st.micAccess.noDevice",
  "device-busy": "st.micAccess.busy",
  "not-needed": "st.micAccess.notNeeded",
  unknown: "st.micAccess.unknown",
} as const satisfies Record<MicAccess, string>;
