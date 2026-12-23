import { describe, expect, it } from "vite-plus/test";
import { parseVoiceUp } from "./schemas";

describe("parseVoiceUp", () => {
  it("accepts deafen with a boolean and rejects other shapes", () => {
    expect(parseVoiceUp({ t: "deafen", on: true })).toEqual({ t: "deafen", on: true });
    expect(parseVoiceUp({ t: "deafen", on: "yes" })).toBeUndefined();
    expect(parseVoiceUp({ t: "deafen" })).toBeUndefined();
  });

  it("keeps the provider the person agreed to, and drops a start that names an unknown one", () => {
    const start = { t: "start", page: { url: "https://a.example/", title: "A", text: "x" } };
    expect(parseVoiceUp({ ...start, provider: "gemini-live" })).toEqual({ ...start, provider: "gemini-live" });
    expect(parseVoiceUp(start)).toEqual(start);
    expect(parseVoiceUp({ ...start, provider: "someone-new" })).toBeUndefined();
  });
});
