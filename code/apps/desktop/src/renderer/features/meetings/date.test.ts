import { afterEach, describe, expect, it, vi } from "vitest";
import { meetingDate } from "./date";

describe("meeting dates", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const at = new Date(2026, 11, 22, 14, 30);

  it("follows the user's region for day and month, and joins the time with a comma", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    expect(meetingDate("en", at)).toMatch(/^22 Dec, /);
    expect(meetingDate("en", at, "long")).toMatch(/^22 December, /);
    expect(meetingDate("en", at)).not.toContain(" at ");
  });

  it("keeps the app's language when the region speaks another one", () => {
    vi.stubGlobal("navigator", { language: "de-DE" });
    expect(meetingDate("en", at)).toMatch(/^Dec 22, /);
  });
});
