import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mic = vi.hoisted(() => ({ state: "denied", busy: false }));
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});
vi.mock("./mic", async (orig) => ({ ...(await orig<typeof import("./mic")>()), useMic: () => mic.state, useMicLevel: () => ({ levels: [0, 0, 0, 0, 0, 0, 0, 0], silent: false, recheck: () => {} }) }));
vi.mock("../dictation", async () => ({
  ...(await vi.importActual<object>("../dictation/MacNotices")),
  ...(await vi.importActual<object>("../dictation/usePermissions")),
  dictation: { openMicrophoneSettings: vi.fn() },
  useDictation: () => ({ settings: { language: "keyboard" } }),
}));

import { WelcomeStep } from "./WelcomeStep";

const html = () => renderToStaticMarkup(<WelcomeStep onNext={() => {}} />);

beforeEach(() => {
  mic.state = "denied";
  mic.busy = false;
});

describe("WelcomeStep", () => {
  it("shows the blocked banner with Open settings, the keyboard language and the footer note", () => {
    const h = html();
    expect(h).toContain("Microphone blocked");
    expect(h).toContain("Open settings");
    expect(h).toContain("Set from your keyboard");
    expect(h).toContain("Everything runs on this computer.");
  });

  it("says when the microphone could not be checked", () => {
    mic.state = "unknown";
    const h = html();
    expect(h).toContain("Could not check");
    expect(h).not.toContain("Microphone blocked");
  });

  it("shows the no-microphone and checking rows, with Continue still enabled", () => {
    for (const m of ["none", "checking"]) {
      mic.state = m;
      const h = html();
      expect(h).not.toContain("Microphone blocked");
      expect(h).not.toMatch(/<button[^>]*disabled[^>]*>Continue/);
    }
  });

  it("renders every Windows state: allowed, blocked, no device, busy, still checking", () => {
    const rows: Array<[string, boolean, string]> = [
      ["granted", false, "Allowed"],
      ["denied", false, "Blocked by Windows"],
      ["none", false, "No microphone found"],
      ["busy", false, "The microphone is busy"],
      ["checking", false, "Checking the microphone"],
    ];
    for (const [state, busy, text] of rows) {
      mic.state = state;
      mic.busy = busy;
      expect(html(), state).toContain(text);
    }
  });

  it("never offers the Mac Allow button on Windows, even when the state is prompt", () => {
    mic.state = "prompt";
    expect(html()).not.toContain(">Allow<");
  });

  it("marks Welcome as the active chip", () => {
    expect(html()).toMatch(/aria-current="step"[^>]*>(?:(?!<\/li>).)*Welcome/);
  });
});
