import { describe, expect, it } from "vite-plus/test";
import { parseLoc } from "./dev-loc";

describe("parseLoc", () => {
  it("accepts a known page and section", () => expect(parseLoc('{"page":"privacy"}')).toEqual({ page: "privacy" }));
  it("rejects unknown pages, junk and nothing", () => {
    expect(parseLoc('{"page":"nope","sub":"general"}')).toBeUndefined();
    expect(parseLoc("{")).toBeUndefined();
    expect(parseLoc(null)).toBeUndefined();
  });
});
