import { afterEach, describe, expect, it, vi } from "vitest";
import { meetingDate, meetingTime } from "./date";

describe("meeting dates", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const at = new Date(2026, 11, 22, 14, 30);

  it("follows the user's region for day and month, and joins the time with a comma", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    expect(meetingDate("en", at)).toMatch(/^22 Dec, /);
    expect(meetingDate("en", at, "long")).toMatch(/^22 December, /);
    expect(meetingDate("en", at)).not.toContain(" at ");
  });

  it("has no leading zero on a 12-hour clock, and keeps it on a 24-hour one", () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    const early = new Date(2026, 11, 22, 2, 5);
    expect(meetingTime("en", early, "h12")).toMatch(/^2:05\sAM$/);
    expect(meetingTime("en", early, "h23")).toBe("02:05");
    expect(meetingTime("de", early, "h23")).toBe("02:05");
  });

  it("keeps the app's language when the region speaks another one", () => {
    vi.stubGlobal("navigator", { language: "de-DE" });
    expect(meetingDate("en", at)).toMatch(/^Dec 22, /);
  });
});
