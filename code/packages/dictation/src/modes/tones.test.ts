import { describe, expect, it } from "vite-plus/test";
import { defaultMode } from "./modes";
import { toneFor, withAppTone } from "./tones";

describe("app tones", () => {
  const tones = { slack: "message", "mail.example.com": "formal", example: "tidy" } as const;
  it("finds the tone of a program, ignoring .exe and case", () => {
    expect(toneFor(tones, "Slack.exe")).toBe("message");
    expect(toneFor(tones, "notepad.exe")).toBeUndefined();
  });
  it("finds the tone of a site in a browser", () => {
    expect(toneFor(tones, "chrome.exe", "https://mail.example.com/inbox")).toBe("formal");
  });
  it("turns the rewrite on for an app in no mode, and leaves a mode alone", () => {
    expect(withAppTone(defaultMode(), tones, { exe: "slack.exe" })).toMatchObject({ rewrite: true, template: "message" });
    expect(withAppTone(defaultMode(), tones, { exe: "notepad.exe" })).toEqual(defaultMode());
    const own = { ...defaultMode(), id: "m1", rewrite: false };
    expect(withAppTone(own, tones, { exe: "slack.exe" })).toBe(own);
  });
});

describe("macOS program names", () => {
  it("a bundle id finds the tone chosen for the short name", () => {
    expect(toneFor({ terminal: "message", winword: "formal", code: "message" }, "com.apple.Terminal")).toBe("message");
    expect(toneFor({ winword: "formal" }, "com.microsoft.Word")).toBe("formal");
    expect(toneFor({ code: "message" }, "com.microsoft.VSCode")).toBe("message");
  });
  it("Windows names are unchanged", () => expect(toneFor({ winword: "formal" }, "WINWORD.EXE")).toBe("formal"));
});
