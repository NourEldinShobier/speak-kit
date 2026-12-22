import { describe, expect, it } from "vite-plus/test";
import type { Voice } from "@speakkit/protocol";
import { filterVoices, initVoices, langLabel, previewText, splitVoices, voiceLine, voicesReducer } from "./model";

const voice = (id: string, over: Partial<Voice> = {}): Voice => ({ id, name: id, lang: "en-US", gender: "female", quality: "A", traits: "", ...over }) as Voice;
const voices = [voice("Heart", { traits: "warm, calm" }), voice("Emma", { lang: "en-GB", traits: "clear" }), voice("Adam", { gender: "male", traits: "deep" })];

describe("voicesReducer", () => {
  it("loads the list and clears an earlier error", () => {
    const s = voicesReducer(voicesReducer(initVoices(), { type: "failed", message: "offline" }), { type: "loaded", voices });
    expect(s.error).toBe("");
    expect(s.voices).toHaveLength(3);
  });

  it("keeps the query", () => {
    expect(voicesReducer(initVoices(), { type: "query", query: "wa" }).query).toBe("wa");
  });
});

describe("filterVoices", () => {
  it("narrows by accent", () => {
    const list = [voice("a"), voice("b", { lang: "en-GB" }), voice("c", { lang: "en-GB", quality: "C" }), voice("d")];
    expect(filterVoices(list, "", "en-GB").map((v) => v.id)).toEqual(["b", "c"]);
  });
  it.each([
    ["", ["Heart", "Emma", "Adam"]],
    ["WARM", ["Heart"]],
    ["a", ["Heart", "Emma", "Adam"]],
    ["zzz", []],
  ] as const)("query %j shows %j", (query, ids) => {
    expect(filterVoices(voices, query).map((v) => v.id)).toEqual(ids);
  });
});

describe("splitVoices", () => {
  const list = ["af_heart", "af_bella", "bf_emma", "am_michael", "am_adam"].map((id) => voice(id));
  it("shows the recommended four, and a default from elsewhere ahead of them", () => {
    expect(splitVoices(list, "af_heart").more.map((v) => v.id)).toEqual(["am_adam"]);
    expect(splitVoices(list, "am_adam").top.map((v) => v.id)[0]).toBe("am_adam");
  });
});

describe("voice labels", () => {
  it("says accent and speaker", () => {
    expect(voiceLine(voice("a"))).toBe("American English, woman");
  });
  it("names the language and the preview sentence", () => {
    expect([langLabel(voice("a")), langLabel(voice("b", { lang: "en-GB" }))]).toEqual([
      "American English",
      "British English",
    ]);
    expect(previewText("Heart")).toBe("Hello, I am Heart. This is how I sound when reading to you.");
  });
});
