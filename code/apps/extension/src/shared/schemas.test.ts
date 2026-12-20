import { describe, expect, it } from "vite-plus/test";
import { parseVoiceUp } from "./schemas";

describe("parseVoiceUp", () => {
  it("accepts deafen with a boolean and rejects other shapes", () => {
    expect(parseVoiceUp({ t: "deafen", on: true })).toEqual({ t: "deafen", on: true });
    expect(parseVoiceUp({ t: "deafen", on: "yes" })).toBeUndefined();
    expect(parseVoiceUp({ t: "deafen" })).toBeUndefined();
  });
});
