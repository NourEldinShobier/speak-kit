import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => "/h" } }));
const { browserStatuses } = await import("./browser-status");
const { clientOf } = await import("./pairing");

const browsers = [
  { id: "chrome", name: "Google Chrome" },
  { id: "edge", name: "Microsoft Edge" },
  { id: "brave", name: "Brave" },
];
const base = { browsers, bundled: "0.8.0", now: 1_000_000, folderUpdatedMs: null };

describe("browserStatuses", () => {
  it("two browsers: one current, one old, one never connected", () => {
    const clients = { "Google Chrome": { version: "0.8.0", lastSeenMs: 1 }, "Microsoft Edge": { version: "0.7.0", lastSeenMs: 1 } };
    expect(browserStatuses({ ...base, clients }).map((s) => [s.id, s.state])).toEqual([
      ["chrome", "up-to-date"],
      ["edge", "needs-click"],
      ["brave", "not-installed"],
    ]);
  });
  it("an older one is updating right after the folder changed, with no step", () => {
    const r = browserStatuses({ ...base, folderUpdatedMs: base.now - 1000, clients: { Brave: { version: "0.7.0", lastSeenMs: 1 } } });
    expect(r[2]).toEqual({ id: "brave", state: "updating" });
  });
  it("older app with newer extension counts as up to date", () => {
    expect(browserStatuses({ ...base, clients: { "Google Chrome": { version: "0.9.0", lastSeenMs: 1 } } })[0]!.state).toBe("up-to-date");
  });
  it("an extension not heard from for 30 days is not shown as installed", () => {
    const now = 40 * 24 * 3600_000;
    expect(browserStatuses({ ...base, now, clients: { Brave: { version: "0.8.0", lastSeenMs: 1 } } })[2]).toEqual({ id: "brave", state: "not-installed" });
  });
  it("a Chromium-only or nameless extension never marks a named browser, it gets its own row", () => {
    for (const k of ["Chromium", ""]) {
      const r = browserStatuses({ ...base, clients: { [k]: { version: "0.8.0", lastSeenMs: 1 } } });
      expect(r.map((x) => [x.id, x.state])).toEqual([
        ["chrome", "not-installed"],
        ["edge", "not-installed"],
        ["brave", "not-installed"],
        ["other", "up-to-date"],
      ]);
    }
  });
  it("an extension named after no detected browser also lands in the extra row, oldest first", () => {
    const r = browserStatuses({ ...base, clients: { Arc: { version: "0.7.0", lastSeenMs: 1 }, Chromium: { version: "0.8.0", lastSeenMs: 1 } } });
    expect(r.at(-1)).toEqual({ id: "other", state: "needs-click", step: "reload-extension" });
  });
  it("needs-click names the step", () => {
    expect(browserStatuses({ ...base, clients: { Brave: { version: "0.1.0", lastSeenMs: 1 } } })[2]).toEqual({ id: "brave", state: "needs-click", step: "reload-extension" });
  });
});
describe("clientOf", () => {
  it("reads version and browser, refuses odd versions", () => {
    expect(clientOf({ "x-speakkit-ext-version": "0.8.0", "x-speakkit-ext-browser": "Brave" })).toEqual({ version: "0.8.0", browser: "Brave" });
    expect(clientOf({ "x-speakkit-ext-version": "<script>" })).toBeNull();
    expect(clientOf({})).toBeNull();
  });
});

describe("a nameless extension next to a named one", () => {
  const two = {
    ...base,
    browsers: [
      { id: "chrome", name: "Google Chrome" },
      { id: "edge", name: "Microsoft Edge" },
    ],
  };
  it("adds no second row when a named browser already reports in", () => {
    const clients = { "Google Chrome": { version: "0.8.0", lastSeenMs: 1 }, Chromium: { version: "0.7.0", lastSeenMs: 1 } };
    expect(browserStatuses({ ...two, clients }).map((s) => [s.id, s.state])).toEqual([
      ["chrome", "up-to-date"],
      ["edge", "not-installed"],
    ]);
  });
  it("belongs to the only detected browser", () => {
    const one = { ...base, browsers: [{ id: "chrome", name: "Google Chrome" }] };
    expect(browserStatuses({ ...one, clients: { Chromium: { version: "0.8.0", lastSeenMs: 1 } } })).toEqual([{ id: "chrome", state: "up-to-date" }]);
  });
});
