import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

let release: () => void = () => {};
vi.mock("./connection", () => ({ connect: () => new Promise<void>((r) => (release = r)) }));
vi.mock("./offscreen", () => ({ hasOffscreen: async () => true, createOffscreen: async () => {}, closeOffscreenIfIdle: async () => {}, sendOffscreen: vi.fn(async () => {}) }));
vi.mock("./voice-state", () => ({ endVoice: async () => {} }));
vi.mock("./state", () => ({ rememberDoc: () => {}, getState: async () => ({ status: "playing" }) }));
vi.mock("../../features/settings", () => ({ loadSettings: async () => ({}), getPort: async () => 47615, getToken: async () => "" }));

import { sendOffscreen } from "./offscreen";
import { runPlayerCommand } from "./player";

const sent = () => vi.mocked(sendOffscreen).mock.calls.map(([m]) => (m as { command: { cmd: string } }).command.cmd);

describe("a play still waiting for the app", () => {
  beforeEach(() => vi.mocked(sendOffscreen).mockClear());

  it("is dropped when Stop is pressed meanwhile", async () => {
    const play = runPlayerCommand({ cmd: "play", doc: {} as never });
    await new Promise((r) => setTimeout(r));
    await runPlayerCommand({ cmd: "stop" });
    release();
    await play;
    expect(sent()).toEqual(["stop"]);
  });

  it("does not hold up a pause", async () => {
    await runPlayerCommand({ cmd: "toggle" });
    expect(sent()).toEqual(["toggle"]);
  });

  it("is sent when nothing stopped it", async () => {
    const play = runPlayerCommand({ cmd: "play", doc: {} as never });
    await new Promise((r) => setTimeout(r));
    release();
    await play;
    expect(sent()).toEqual(["play"]);
  });
});
