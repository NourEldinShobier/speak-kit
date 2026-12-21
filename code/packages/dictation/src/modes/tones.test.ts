import { describe, expect, it } from "vite-plus/test";
import { defaultMode } from "./modes";
import { toneFor, toneTemplate, withAppTone } from "./tones";

describe("app tones", () => {
  const tones = { slack: "casual", "mail.example.com": "formal", example: "neutral" } as const;
  it("maps a tone to a writer template", () => {
    expect([toneTemplate("casual"), toneTemplate("neutral"), toneTemplate("formal")]).toEqual(["message", "tidy", "formal"]);
  });
  it("finds the tone of a program, ignoring .exe and case", () => {
    expect(toneFor(tones, "Slack.exe")).toBe("casual");
    expect(toneFor(tones, "notepad.exe")).toBeUndefined();
  });
  it("finds the tone of a site in a browser", () => {
    expect(toneFor(tones, "chrome.exe", "https://mail.example.com/inbox")).toBe("formal");
  });
  it("turns the rewrite on for an app in no mode, and leaves a mode alone", () => {
    expect(withAppTone(defaultMode(), tones, "slack.exe")).toMatchObject({ rewrite: true, template: "message" });
    expect(withAppTone(defaultMode(), tones, "notepad.exe")).toEqual(defaultMode());
    const own = { ...defaultMode(), id: "m1", rewrite: false };
    expect(withAppTone(own, tones, "slack.exe")).toBe(own);
  });
});

describe("macOS program names", () => {
  it("a bundle id finds the tone chosen for the short name", () => {
    expect(toneFor({ terminal: "casual", winword: "formal", code: "casual" }, "com.apple.Terminal")).toBe("casual");
    expect(toneFor({ winword: "formal" }, "com.microsoft.Word")).toBe("formal");
    expect(toneFor({ code: "casual" }, "com.microsoft.VSCode")).toBe("casual");
  });
  it("Windows names are unchanged", () => expect(toneFor({ winword: "formal" }, "WINWORD.EXE")).toBe("formal"));
});
