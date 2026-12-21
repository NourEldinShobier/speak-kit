import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mic = vi.hoisted(() => ({ state: "denied" }));
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});
vi.mock("./mic", () => ({ useMic: () => mic.state, useMicLevel: () => ({ levels: [0, 0, 0, 0, 0, 0, 0, 0], silent: false, recheck: () => {} }) }));
vi.mock("../dictation", () => ({
  dictation: { openMicrophoneSettings: vi.fn() },
  useDictation: () => ({ settings: { language: "keyboard" } }),
}));

import { WelcomeStep } from "./WelcomeStep";

const html = () => renderToStaticMarkup(<WelcomeStep onNext={() => {}} />);

beforeEach(() => {
  mic.state = "denied";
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

  it("marks Welcome as the active chip", () => {
    expect(html()).toMatch(/aria-current="step"[^>]*>(?:(?!<\/li>).)*Welcome/);
  });
});
