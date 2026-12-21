import { describe, expect, it, vi } from "vite-plus/test";
import type { PermissionState } from "../../../shared/permissions/channels";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
vi.mock("../dictation", () => ({ dictation: {} }));
import { micCopy, micFromStatus } from "./mic";

const status = (microphone: PermissionState, platform: PermissionsStatus["platform"] = "win32"): PermissionsStatus => ({
  platform,
  states: { microphone, accessibility: "not-needed", "input-monitoring": "not-needed" },
  guides: { dictation: { steps: [], next: null } },
});

describe("micFromStatus", () => {
  it("maps every system state; unknown and a status that has not arrived never read as blocked", () => {
    expect(micFromStatus(null)).toBe("checking");
    expect(micFromStatus(status("granted"))).toBe("granted");
    expect(micFromStatus(status("denied"))).toBe("denied");
    expect(micFromStatus(status("restricted", "darwin"))).toBe("denied");
    expect(micFromStatus(status("not-asked", "darwin"))).toBe("prompt");
    expect(micFromStatus(status("unknown"))).toBe("unknown");
    expect(micFromStatus(status("not-needed"))).toBe("unknown");
  });
});

describe("micCopy", () => {
  it("names the right system and only Mac may be asked", () => {
    expect(micCopy("darwin")).toEqual({ denied: "setup.micDeniedMac", blockedBody: "setup.micBlockedBodyMac", canAsk: true });
    for (const p of ["win32", "other", undefined] as const) expect(micCopy(p)).toMatchObject({ denied: "setup.micDenied", canAsk: false });
  });
});

describe("micFromStatus device states", () => {
  it("no microphone and a busy one are their own states on both systems, not a block", () => {
    for (const p of ["win32", "darwin"] as const) {
      expect(micFromStatus(status("no-device", p))).toBe("none");
      expect(micFromStatus(status("device-busy", p))).toBe("busy");
    }
  });
});
