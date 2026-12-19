import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron-log/main", () => ({ default: {} }));
const { originOf, watchCrashes } = await import("./crash-log");

describe("originOf", () => {
  it("drops the query and hash, keeps only the file of a file page", () => {
    expect(originOf("http://localhost:5273/index.html?code=abc#x")).toBe("http://localhost:5273/index.html");
    expect(originOf("file:///C:/Users/me/app/dist/renderer/hud.html?x=1")).toBe("hud.html");
    expect(originOf("not a url")).toBe("");
  });
});

describe("watchCrashes", () => {
  it("writes the events of dead renderer and child processes and of windows that stop answering", () => {
    const app = new EventEmitter();
    const calls: unknown[][] = [];
    watchCrashes(app as never, ((...a: unknown[]) => void calls.push(a)) as never);
    const wc = Object.assign(new EventEmitter(), { getURL: () => "http://localhost:5273/index.html?secret=1" });
    app.emit("render-process-gone", {}, wc, { reason: "crashed", exitCode: 139 });
    app.emit("child-process-gone", {}, { type: "Utility", reason: "abnormal-exit", exitCode: 3, name: "Speak Kit model host" });
    app.emit("web-contents-created", {}, wc);
    wc.emit("unresponsive");
    expect(calls).toEqual([
      ["error", "renderer.gone", { ctx: { reason: "crashed", exitCode: 139, page: "http://localhost:5273/index.html" } }],
      ["error", "child.gone", { ctx: { type: "Utility", reason: "abnormal-exit", exitCode: 3, name: "Speak Kit model host" } }],
      ["warn", "window.unresponsive", { ctx: { page: "http://localhost:5273/index.html" } }],
    ]);
  });
});
