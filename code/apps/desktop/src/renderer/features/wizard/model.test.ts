import { describe, expect, it } from "vite-plus/test";
import { connectPhase, etaMinutes, folderNote, initWizard, modelPhase, wizardReducer } from "./model";
import { parseConfig } from "../../../shared/schemas";

describe("wizardReducer", () => {
  it("starts on the given step and moves between the three steps", () => {
    expect(initWizard()).toEqual({ step: 0, skipped: false });
    expect(wizardReducer(initWizard(), { type: "go", step: 2 }).step).toBe(2);
    expect(wizardReducer(initWizard(2), { type: "skip" }).skipped).toBe(true);
  });
});

describe("setup step migration", () => {
  it("maps the five old steps onto three", () => {
    expect([0, 1, 2, 3, 4].map((n) => parseConfig({ setupStep: n }).setupStep)).toEqual([0, 1, 2, 2, 2]);
    expect(parseConfig({ setupStep: 9 }).setupStep).toBe(0);
  });
});

describe("modelPhase", () => {
  const base = { installed: false, viewFailed: false, online: true };
  it("tells the states apart", () => {
    expect(modelPhase({ ...base, installed: true })).toBe("ready");
    expect(modelPhase({ ...base, transferState: "running" })).toBe("downloading");
    expect(modelPhase({ ...base, transferState: "running", online: false })).toBe("offline");
    expect(modelPhase({ ...base, failure: { kind: "unreachable" } })).toBe("failed");
    expect(modelPhase({ ...base, failure: { kind: "unreachable" }, online: false })).toBe("offline");
    expect(modelPhase({ ...base, online: false })).toBe("offline");
    expect(modelPhase({ ...base, failure: { kind: "disk" } })).toBe("folder");
    expect(modelPhase({ ...base, viewFailed: true })).toBe("folder");
    expect(modelPhase(base)).toBe("starting");
  });
  it("rounds the estimate up to whole minutes", () => {
    expect(etaMinutes(61)).toBe(2);
    expect(etaMinutes(undefined)).toBeUndefined();
  });
});

describe("connectPhase", () => {
  it("is connected once the extension called", () => {
    expect(connectPhase(null)).toBe("idle");
    expect(connectPhase(5, 10)).toBe("connected");
    expect(connectPhase(5, 5 + 2 * 3_600_000)).toBe("idle");
  });
});

describe("folderNote", () => {
  it("names the chosen folder", () => expect(folderNote("D:\\models", "Set to {dir}.")).toBe("Set to D:\\models."));
  it("is empty when the dialog was cancelled", () => expect(folderNote(null, "Set to {dir}.")).toBe(""));
});
