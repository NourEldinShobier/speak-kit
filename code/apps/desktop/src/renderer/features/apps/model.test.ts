import { describe, expect, it } from "vite-plus/test";
import { keyFor, labelOf, rowsOf, seenOf, without, withTone } from "./model";

describe("apps model", () => {
  it("lists programs dictated in, unless removed since their last dictation", () => {
    const seen = seenOf([{ app: "Slack.exe", at: 5 }, { app: "slack", at: 9 }, { app: "code.exe", appName: "Code", at: 2 }, { at: 1 }]);
    expect(Object.keys(seen).sort()).toEqual(["code", "slack"]);
    expect(rowsOf({}, seen).map((r) => [r.key, r.tone])).toEqual([["code", "neutral"], ["slack", "neutral"]]);
    expect(rowsOf({}, seen, { slack: 9, code: 1 }).map((r) => r.key)).toEqual(["code"]);
    expect(rowsOf({ slack: "formal" }, seen, { slack: 20 }).map((r) => r.key)).toEqual(["code", "slack"]);
  });
  it("names programs and sites", () => {
    expect(labelOf("code")).toBe("VS Code");
    expect(labelOf("slack")).toBe("Slack");
    expect(labelOf("mail.google.com")).toBe("mail.google.com");
  });
  it("lists rows by name with their kind", () => {
    expect(rowsOf({ slack: "casual", "a.com": "formal" }).map((r) => [r.name, r.kind, r.tone])).toEqual([
      ["a.com", "site", "formal"],
      ["Slack", "app", "casual"],
    ]);
  });
  it("checks what was typed", () => {
    expect(keyFor("app", " Slack.EXE ", {})).toEqual({ ok: true, key: "slack" });
    expect(keyFor("app", "slack", { slack: "casual" })).toEqual({ ok: false, error: "exists" });
    expect(keyFor("app", " ", {})).toEqual({ ok: false, error: "empty" });
    expect(keyFor("site", "intranet", {})).toEqual({ ok: false, error: "bad-site" });
    expect(keyFor("site", "https://www.Example.com/x", {})).toEqual({ ok: true, key: "example.com" });
  });
  it("sets and removes a tone without touching the original", () => {
    const a = { slack: "casual" } as const;
    expect(withTone(a, "slack", "formal")).toEqual({ slack: "formal" });
    expect(without(a, "slack")).toEqual({});
    expect(a).toEqual({ slack: "casual" });
  });
});
