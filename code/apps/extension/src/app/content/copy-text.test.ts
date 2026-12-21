import { describe, expect, it, vi } from "vite-plus/test";
import { copyText } from "./handlers";

describe("copyText", () => {
  it("tells the user when the page denies clipboard access", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
    const onFail = vi.fn();
    await copyText("hi", onFail);
    expect(onFail).toHaveBeenCalledOnce();
  });
  it("tells the user when there is no clipboard", async () => {
    vi.stubGlobal("navigator", {});
    const onFail = vi.fn();
    await copyText("hi", onFail);
    expect(onFail).toHaveBeenCalledOnce();
  });
  it("stays quiet on success", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const onFail = vi.fn();
    await copyText("hi", onFail);
    expect(writeText).toHaveBeenCalledWith("hi");
    expect(onFail).not.toHaveBeenCalled();
  });
});
