import type { PermissionId, PermissionState } from "../../../shared/permissions/channels";
import type { AccessState } from "../../dictation";
import type { PermissionsAdapter } from "./service";

/** The parts of Electron's systemPreferences used here. */
export interface Prefs {
  isTrustedAccessibilityClient(prompt: boolean): boolean;
  getMediaAccessStatus(kind: "microphone"): string;
  askForMediaAccess(kind: "microphone"): Promise<boolean>;
}

export interface MacInputMonitoring {
  status(): AccessState;
  request(): boolean;
}

/** The system calls a permission nobody was asked about yet "not-determined". */
const MEDIA: Record<string, PermissionState> = { granted: "granted", denied: "denied", restricted: "restricted", "not-determined": "not-asked" };
const media = (raw: string): PermissionState => MEDIA[raw] ?? "unknown";

const MAC_PANES: Record<PermissionId, string> = {
  accessibility: "Privacy_Accessibility",
  "input-monitoring": "Privacy_ListenEvent",
  microphone: "Privacy_Microphone",
};

/** What the Mac adapter asks of the app and the system beyond permissions. */
export interface MacHost {
  secureInput(): Promise<boolean>;
  /** A packaged build that is not in the Applications folder. False in development builds. */
  misplaced(): boolean;
  /** Electron's moveToApplicationsFolder with a handler that leaves an existing copy alone: true when the move was done. */
  move(onConflict: () => void): boolean;
}

export function macAdapter(prefs: Prefs, inputMonitoring: () => Promise<MacInputMonitoring>, host?: MacHost): PermissionsAdapter {
  // The system never reports a refusal for Accessibility, so a prompt we showed and a still-untrusted app mean the person said no.
  let accessibilityAsked = false;
  return {
    platform: "darwin",
    async read(id) {
      switch (id) {
        case "accessibility":
          if (prefs.isTrustedAccessibilityClient(false)) return "granted";
          return accessibilityAsked ? "denied" : "not-asked";
        case "input-monitoring": {
          const s = (await inputMonitoring()).status();
          return s === "unknown" ? "not-asked" : s;
        }
        case "microphone":
          return media(prefs.getMediaAccessStatus("microphone"));
      }
    },
    async prompt(id) {
      switch (id) {
        case "accessibility":
          accessibilityAsked = true;
          prefs.isTrustedAccessibilityClient(true);
          return true;
        case "input-monitoring":
          (await inputMonitoring()).request();
          return true;
        case "microphone":
          await prefs.askForMediaAccess("microphone");
          return true;
      }
    },
    settingsUrl: (id) => `x-apple.systempreferences:com.apple.preference.security?${MAC_PANES[id]}`,
    ...(host && {
      system: {
        secureInput: host.secureInput,
        misplaced: host.misplaced,
        move() {
          let conflict = false;
          try {
            if (host.move(() => (conflict = true))) return "moved"; // the app relaunches right after
          } catch {
            // the system refused outright: reported as a failed move
          }
          return conflict ? "exists" : "failed";
        },
      },
    }),
  };
}

/** Windows has a microphone switch only; the other permissions do not exist there. */
export function windowsAdapter(prefs: Pick<Prefs, "getMediaAccessStatus">): PermissionsAdapter {
  return {
    platform: "win32",
    read: async (id) => (id === "microphone" ? media(prefs.getMediaAccessStatus("microphone")) : "not-needed"),
    prompt: async () => false,
    settingsUrl: (id) => (id === "microphone" ? "ms-settings:privacy-microphone" : null),
  };
}

export const noPermissionsAdapter: PermissionsAdapter = { platform: "other", read: async () => "not-needed", prompt: async () => false, settingsUrl: () => null };
