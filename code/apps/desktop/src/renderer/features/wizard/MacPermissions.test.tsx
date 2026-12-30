import { describe, expect, it, vi } from "vite-plus/test";
import type { PermissionId, PermissionState } from "../../../shared/permissions/channels";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
import { guideFor } from "../../../shared/permissions/guide";
import { macNotices } from "../dictation/MacNotices";
import { macRows } from "./MacPermissions";

// MacPermissions imports the dictation feature's index, whose bridge reads the window when it loads.
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitDictation: {} };
});

const status = (platform: PermissionsStatus["platform"], s: Partial<Record<PermissionId, PermissionState>>): PermissionsStatus => {
  const states = { accessibility: "granted", "input-monitoring": "granted", microphone: "granted", ...s } as PermissionsStatus["states"];
  return { platform, states, guides: { dictation: guideFor(states, "dictation") } };
};

describe("Mac rows of setup", () => {
  it("never show on Windows or before the status arrives, whatever the states are", () => {
    expect(macRows(null, true)).toEqual({ show: false, restart: false });
    expect(macRows(status("win32", { accessibility: "not-needed", "input-monitoring": "not-needed" }), true)).toEqual({ show: false, restart: false });
    expect(macRows(status("other", {}), true).show).toBe(false);
  });
  it("show on a Mac, and ask for a restart only when both are allowed yet the listener did not start", () => {
    for (const s of ["not-asked", "denied", "restricted", "unknown"] as const) expect(macRows(status("darwin", { accessibility: s }), true)).toEqual({ show: true, restart: false });
    expect(macRows(status("darwin", {}), true)).toEqual({ show: true, restart: true });
    expect(macRows(status("darwin", {}), false)).toEqual({ show: true, restart: false });
  });
});

describe("Mac notices", () => {
  it("show only on a Mac, and only while the status says so", () => {
    const mac = (extra: Partial<PermissionsStatus>) => ({ ...status("darwin", {}), ...extra });
    expect(macNotices(null)).toEqual({ secureInput: false, misplaced: false });
    expect(macNotices(mac({ secureInput: true, misplaced: true }))).toEqual({ secureInput: true, misplaced: true });
    expect(macNotices(mac({ secureInput: false }))).toEqual({ secureInput: false, misplaced: false });
    expect(macNotices({ ...status("win32", {}), secureInput: true, misplaced: true })).toEqual({ secureInput: false, misplaced: false });
  });
});
