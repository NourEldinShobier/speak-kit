import { describe, expect, it, vi } from "vitest";
import { MIN_GAP_MS, compareVersions, gaveUp, selfUpdate, type SelfUpdateDeps } from "./self-update";

const deps = (o: Partial<SelfUpdateDeps> = {}): SelfUpdateDeps & { reload: ReturnType<typeof vi.fn>; remember: ReturnType<typeof vi.fn> } =>
  ({ running: "0.7.0", disk: "0.8.0", busy: async () => false, attempted: async () => undefined, remember: vi.fn(async () => undefined), reload: vi.fn(), ...o }) as never;

describe("selfUpdate", () => {
  it("reloads when idle and the disk build is newer, after remembering the attempt", async () => {
    const d = deps();
    expect(await selfUpdate(d)).toBe("reload");
    expect(d.remember).toHaveBeenCalledWith({ version: "0.8.0", at: expect.any(Number) });
    expect(d.reload).toHaveBeenCalledOnce();
  });
  it("waits while busy (reading, voice chat, compose box) and reloads once idle", async () => {
    let busy = true;
    const d = deps({ busy: async () => busy });
    expect(await selfUpdate(d)).toBe("wait");
    expect(d.reload).not.toHaveBeenCalled();
    busy = false;
    expect(await selfUpdate(d)).toBe("reload");
  });
  it("tries once per version: a second attempt for the same version gives up", async () => {
    const d = deps({ attempted: async () => ({ version: "0.8.0", at: 0 }) });
    expect(await selfUpdate(d)).toBe("gave-up");
    expect(d.reload).not.toHaveBeenCalled();
    expect(await selfUpdate(deps({ disk: "0.9.0", attempted: async () => ({ version: "0.8.0", at: 0 }) }))).toBe("reload");
  });
  it("never reloads twice within the minimum gap, even for ever newer versions, and ignores malformed versions", async () => {
    const d = deps({ disk: "0.9.0", attempted: async () => ({ version: "0.8.0", at: 1000 }), now: () => 1000 + MIN_GAP_MS - 1 });
    expect(await selfUpdate(d)).toBe("wait");
    expect(d.reload).not.toHaveBeenCalled();
    for (const disk of ["99999999", "1.2.3.4.5", "9.0-evil", "9.0.0\n"]) expect(await selfUpdate(deps({ disk }))).toBe("none");
  });
  it("does nothing when versions match, when the extension is newer than the app, or without a disk version", async () => {
    for (const o of [{ disk: "0.7.0" }, { disk: "0.6.0" }, { disk: undefined }]) {
      const d = deps(o);
      expect(await selfUpdate(d)).toBe("none");
      expect(d.reload).not.toHaveBeenCalled();
    }
  });
  it("orders versions numerically", () => expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0));
});

describe("gaveUp", () => {
  it("is true only when a reload for the disk build was done and the old build still runs", () => {
    expect(gaveUp("0.7.0", "0.8.0", { version: "0.8.0", at: 1 })).toBe(true);
    expect(gaveUp("0.8.0", "0.8.0", { version: "0.8.0", at: 1 })).toBe(false); // the update took
    expect(gaveUp("0.7.0", "0.8.0", undefined)).toBe(false);
    expect(gaveUp("0.7.0", "0.8.0", { version: "0.7.5", at: 1 })).toBe(false);
    expect(gaveUp("0.7.0", undefined, { version: "0.8.0", at: 1 })).toBe(false);
  });
});
