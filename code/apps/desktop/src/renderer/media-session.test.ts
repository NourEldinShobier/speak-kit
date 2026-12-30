import { describe, expect, it } from "vite-plus/test";
import type { ReaderCommand } from "../shared/reader";
import { bindMediaKeys, showReading, type SessionLike } from "./media-session";

const session = () => {
  const handlers = new Map<string, () => void>();
  const s: SessionLike = { metadata: undefined, playbackState: "none", setActionHandler: (a, h) => void (h ? handlers.set(a, h) : handlers.delete(a)) };
  return { s, handlers };
};
const meta = (m: object) => ({ ...m });

describe("showReading", () => {
  it.each([
    ["preparing", "playing"],
    ["playing", "playing"],
    ["paused", "paused"],
    ["finished", "paused"],
    ["error", "none"],
    ["idle", "none"],
  ] as const)("%s shows as %s", (status, state) => {
    const { s } = session();
    showReading(s, { status, title: "Hello." }, meta);
    expect(s.playbackState).toBe(state);
  });

  it("names the reading and the app, and clears when idle", () => {
    const { s } = session();
    showReading(s, { status: "playing", title: "Hello." }, meta);
    expect(s.metadata).toEqual({ title: "Hello.", artist: "Speak Kit", album: "Speak Kit" });
    showReading(s, { status: "playing", title: "" }, meta);
    expect(s.metadata).toMatchObject({ title: "Speak Kit" });
    showReading(s, { status: "idle", title: "" }, meta);
    expect(s.metadata).toBeNull();
  });
});

describe("bindMediaKeys", () => {
  it("maps the keys onto the reading", () => {
    const { s, handlers } = session();
    const sent: ReaderCommand[] = [];
    let status: "paused" | "finished" = "paused";
    bindMediaKeys(
      s,
      (c) => sent.push(c),
      () => status,
    );
    for (const k of ["play", "pause", "stop", "previoustrack", "nexttrack"]) handlers.get(k)!();
    status = "finished";
    handlers.get("play")!();
    expect(sent).toEqual([{ type: "resume" }, { type: "pause" }, { type: "stop" }, { type: "step", by: -1 }, { type: "step", by: 1 }, { type: "replay" }]);
  });
});
