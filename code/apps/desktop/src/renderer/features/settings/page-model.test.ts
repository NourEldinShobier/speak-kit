import { describe, expect, it } from "vite-plus/test";
import { countKeys, storageTotal } from "./page-model";

describe("settings page model", () => {
  it("counts the listed shortcuts and the ones with a key", () => {
    expect(countKeys(["ControlRight", "", "Escape"])).toEqual({ total: 3, set: 2 });
  });

  it("adds up every storage part", () => {
    expect(storageTotal({ modelsDir: "", logsDir: "", modelsBytes: 1, cacheBytes: 2, logsBytes: 3, otherBytes: 4, diskBytes: 0 })).toBe(10);
  });
});
