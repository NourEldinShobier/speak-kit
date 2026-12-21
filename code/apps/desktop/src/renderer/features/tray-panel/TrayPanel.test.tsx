import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { TrayPanelView } from "../../../shared/tray-panel";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {} };
});

import { TrayPanel } from "./TrayPanel";

const panel = (view: TrayPanelView) => renderToStaticMarkup(<TrayPanel view={view} act={() => {}} />);

describe("TrayPanel", () => {
  it("idle: the dictation key and only Open Speak Kit", () => {
    const html = panel({ mode: "idle", key: "Right Ctrl" });
    expect(html).toContain("Hold Right Ctrl to dictate");
    expect(html).toContain("Open Speak Kit");
    expect(html).not.toContain("Cancel");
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
