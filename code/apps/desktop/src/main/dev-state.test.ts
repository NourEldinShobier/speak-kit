import { describe, expect, it, vi } from "vite-plus/test";
import { listenDevReload } from "./dev-state";

describe("listenDevReload", () => {
  it("reloads every window on a reload message only", () => {
    const reload = vi.fn();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    listenDevReload(() => [{ webContents: { reload } }, { webContents: { reload } }]);
    process.emit("message", "other", undefined);
    expect(reload).not.toHaveBeenCalled();
    process.emit("message", "reload", undefined);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
