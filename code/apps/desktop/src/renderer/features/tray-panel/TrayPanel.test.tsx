import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { TrayPanelView } from "../../../shared/tray-panel";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {} };
});

import { TrayPanel } from "./TrayPanel";

const panel = (view: TrayPanelView) => renderToStaticMarkup(<TrayPanel view={view} act={() => {}} />);

describe("TrayPanel", () => {
  it("idle: the dictation switch, the meeting row, Open and Quit", () => {
    const html = panel({ mode: "idle", dictation: { on: true, key: "Right Ctrl" }, last: { text: "Can we move it", app: "Outlook", at: Date.now() } });
    for (const text of ["Hold Right Ctrl and talk", "Record a meeting", "Last dictation", "Outlook", "Open Speak Kit", "Quit Speak Kit"]) expect(html).toContain(text);
    expect(html).not.toContain("Cancel");
  });
  it("recording, reading and a stopped hotkey", () => {
    const html = panel({
      mode: "idle",
      dictation: { on: true, key: "Right Ctrl", failed: true },
      meeting: { id: "1", title: "Planning call", seconds: 751 },
      reading: { paused: false, n: 1, total: 3, title: "One short sentence" },
    });
    for (const text of ["Recording 12:31", "Planning call", "You and computer sound", "Reading, sentence 1 of 3", "Pause", "Dictation stopped", "Not working", "Restart"]) expect(html).toContain(text);
    expect(html).not.toContain("Record a meeting");
    // The title leads to the recording page, beside its own Stop.
    expect(html).toMatch(/<button[^>]*class="tp-row__open"[^>]*>(?:(?!<\/button>).)*Planning call/);
  });
  it("dictating: what is happening, with Cancel beside Open Speak Kit", () => {
    const html = panel({ mode: "dictating", key: "Right Ctrl", app: "Notepad" });
    for (const text of ["Dictating", "Into: Notepad", "Listening. Release Right Ctrl to type.", "Cancel", "Open Speak Kit"]) expect(html).toContain(text);
  });
  it("exporting: file, sentence, percent and Cancel export", () => {
    const html = panel({ mode: "exporting", name: "Why local-first matters.mp3", percent: 58, sentence: { n: 2, total: 3 } });
    for (const text of ["Exporting audio", "Why local-first matters.mp3", "Sentence 2 of 3", "58%", "Cancel export", "Open Speak Kit"]) expect(html).toContain(text);
    expect(html).toContain('role="progressbar"');
  });
});
