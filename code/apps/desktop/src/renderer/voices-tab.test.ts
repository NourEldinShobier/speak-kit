import { describe, expect, it, vi } from "vite-plus/test";
import { navigate } from "./shell-model";
import { onVoicesTab } from "./voices-tab";

describe("going to a Voices route that is already open", () => {
  it("asks the open page for that route's tab", () => {
    const seen = vi.fn();
    const stop = onVoicesTab(seen);
    navigate(() => {}, { page: "voice-chat" });
    navigate(() => {}, { page: "voices" });
    navigate(() => {}, { page: "library" });
    stop();
    navigate(() => {}, { page: "voice-chat" });
    expect(seen.mock.calls).toEqual([["chat"], ["voices"]]);
  });
});
