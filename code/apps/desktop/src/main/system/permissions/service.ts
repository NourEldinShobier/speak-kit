import { DEVICE_STATES, PERMISSION_IDS, type PermissionId, type PermissionState } from "../../../shared/permissions/channels";
import type { MoveResult, PermissionsStatus } from "../../../shared/permissions/contract";
import { FEATURES, guideFor } from "../../../shared/permissions/guide";

/** What one operating system can tell and do about its permissions. */
export interface PermissionsAdapter {
  platform: PermissionsStatus["platform"];
  read(id: PermissionId): Promise<PermissionState>;
  /** Shows the system's own prompt. False when the system has none for this permission (it is granted in settings only). */
  prompt(id: PermissionId): Promise<boolean>;
  /** Address of the settings pane for this permission, or null when there is none. */
  settingsUrl(id: PermissionId): string | null;
  /** Only macOS has these: Secure Input held by another app, and the app running outside Applications. */
  system?: {
    secureInput(): Promise<boolean>;
    misplaced(): boolean;
    /** Moves the app to Applications (the app relaunches when it works). Only from a click. */
    move(): MoveResult;
  };
}

interface Deps {
  adapter: PermissionsAdapter;
  openUrl(url: string): Promise<void>;
  /** What the microphone hardware says once the permission is granted: nothing plugged in, or in use by another app. Null when it is fine or not known. */
  micDevice?(): "no-device" | "device-busy" | null;
  /** Called when the status differs from the last one reported. */
  onChange?(status: PermissionsStatus): void;
}

export interface Permissions {
  /** Reads every permission now; reports a change to `onChange` (call it again when the app window gets focus again: nothing tells us when the person flips a switch in System Settings). */
  status(): Promise<PermissionsStatus>;
  request(id: PermissionId): Promise<PermissionsStatus>;
  openSettings(id: PermissionId): Promise<boolean>;
  moveToApplications(): MoveResult;
}

export function createPermissions({ adapter, openUrl, onChange, micDevice }: Deps): Permissions {
  let last = "";
  const read = async (id: PermissionId): Promise<PermissionState> => {
    try {
      const state = await adapter.read(id);
      return id === "microphone" && state === "granted" ? (micDevice?.() ?? state) : state;
    } catch {
      return "unknown";
    }
  };
  const status = async (): Promise<PermissionsStatus> => {
    const states = Object.fromEntries(await Promise.all(PERMISSION_IDS.map(async (id) => [id, await read(id)]))) as PermissionsStatus["states"];
    const guides = Object.fromEntries(FEATURES.map((f) => [f, guideFor(states, f)])) as PermissionsStatus["guides"];
    const s: PermissionsStatus = { platform: adapter.platform, states, guides };
    if (adapter.system) {
      s.secureInput = await adapter.system.secureInput().catch(() => false);
      s.misplaced = adapter.system.misplaced();
    }
    const key = JSON.stringify(s);
    if (key !== last) {
      last = key;
      onChange?.(s);
    }
    return s;
  };
  const openSettings = async (id: PermissionId): Promise<boolean> => {
    const url = adapter.settingsUrl(id);
    if (!url) return false;
    try {
      await openUrl(url);
      return true;
    } catch {
      return false;
    }
  };
  return {
    status,
    openSettings,
    moveToApplications: () => (adapter.system?.misplaced() ? adapter.system.move() : "not-needed"),
    async request(id) {
      // The system shows its prompt once; after a refusal (or when it has none) only the settings pane can change the answer.
      const state = await read(id);
      const prompted = state === "not-asked" ? await adapter.prompt(id).catch(() => false) : false;
      if (!prompted && state !== "granted" && state !== "not-needed" && !DEVICE_STATES.includes(state)) await openSettings(id);
      return status();
    },
  };
}

/** Runs `tick` every few seconds, but only while `visible()` says one of our windows is on screen: nothing runs on a timer for a hidden app. Returns the stop function. */
export function pollWhileVisible(
  visible: () => boolean,
  tick: () => void,
  { everyMs = 3000, timers = globalThis }: { everyMs?: number; timers?: Pick<typeof globalThis, "setInterval" | "clearInterval"> } = {},
): () => void {
  const id = timers.setInterval(() => visible() && tick(), everyMs);
  return () => timers.clearInterval(id);
}
