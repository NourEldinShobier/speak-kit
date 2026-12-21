import * as v from "valibot";
import { PERMISSION_IDS, type PermissionId, type PermissionMethod, type PermissionState } from "./channels";
import type { Guide, PermissionFeature } from "./guide";

export type { PermissionState };

export interface PermissionsStatus {
  platform: "darwin" | "win32" | "other";
  states: Record<PermissionId, PermissionState>;
  /** First-use steps per feature, in the order the system should be asked. */
  guides: Record<PermissionFeature, Guide>;
  /** macOS only (absent elsewhere): another app has switched on Secure Input, so the shortcut hears nothing until that field is closed. */
  secureInput?: boolean;
  /** macOS only (absent elsewhere): a packaged app that is not in the Applications folder (Downloads, the disk image). */
  misplaced?: boolean;
}

/** "moved": the app relaunches from Applications; "exists": a copy is already there and was left alone; "failed": macOS refused or the move did not work. */
export type MoveResult = "moved" | "exists" | "failed" | "not-needed";

export interface PermissionsBridge {
  /** Reads every permission now. */
  status(): Promise<PermissionsStatus>;
  /** Asks the system to show its own prompt where it has one (Microphone, Accessibility, Input Monitoring); otherwise opens the matching settings pane. Returns the status afterwards. */
  request(id: PermissionId): Promise<PermissionsStatus>;
  /** Opens the system settings pane for this permission. False when this system has none. */
  openSettings(id: PermissionId): Promise<boolean>;
  /** Relaunches Speak Kit: a permission granted while the app runs often only takes effect in a new process (the key listener on macOS). */
  restart(): Promise<void>;
  /** Moves the app to Applications and relaunches it (macOS, packaged builds only). Call it only from a click. */
  moveToApplications(): Promise<MoveResult>;
  onStatus(cb: (s: PermissionsStatus) => void): () => void;
}

const id = v.picklist(PERMISSION_IDS);

export const PERMISSION_ARGS = {
  status: v.tuple([]),
  request: v.tuple([id]),
  openSettings: v.tuple([id]),
  restart: v.tuple([]),
  moveToApplications: v.tuple([]),
} as const satisfies Record<PermissionMethod, v.GenericSchema<unknown[]>>;
