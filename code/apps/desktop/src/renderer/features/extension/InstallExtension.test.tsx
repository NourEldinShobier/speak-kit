import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { ExtensionInfo } from "../../../shared/ipc";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { InstallView } from "./InstallExtension";

const info = (over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ ready: true, failed: false, folder: "C:\\Users\\a\\AppData\\Local\\SpeakKit\\extension", browsers: [{ id: "chrome", name: "Google Chrome" }], selected: "chrome", connected: false, ...over });
const view = (i: ExtensionInfo, connected = false, error: string | null = null) => renderToStaticMarkup(<InstallView info={i} connected={connected} browser={i.selected} error={error} onPick={() => {}} onOpen={() => {}} onCopy={() => {}} onShow={() => {}} />);

describe("InstallView", () => {
  it("shows the status, the actions, the three steps with the folder and the experimental drag", () => {
    const html = view(info());
    for (const text of ["Not connected yet", "Open extensions page", "Copy folder path", "Show folder", "Developer mode", "Load unpacked", "SpeakKit\\extension", "Drag this into the extensions page", "Experimental", "use the steps above"]) expect(html).toContain(text);
    expect(html).not.toContain("Connected<");
  });

  it("says Connected once the extension has called", () => {
    expect(view(info(), true)).toContain("Connected");
  });

  it("without a browser keeps the steps and the copy actions but no Open button", () => {
    const html = view(info({ browsers: [], selected: null }));
    expect(html).toContain("No Chromium-based browser was found");
    expect(html).not.toContain("Open extensions page");
    expect(html).toContain("Load unpacked");
  });

  it("a build without the extension shows only the notice", () => {
    const html = view(info({ folder: null }));
    expect(html).toContain("no bundled extension");
    expect(html).not.toContain("Load unpacked");
  });

  it("while preparing, says so and disables the buttons", () => {
    const html = view(info({ ready: false, folder: null }));
    expect(html).toContain("Preparing the extension folder…");
    expect(html).not.toContain("Load unpacked");
  });

  it("a failed copy shows the missing-folder error, not the no-extension notice", () => {
    const html = view(info({ folder: null, failed: true }));
    expect(html).toContain("missing or incomplete");
    expect(html).not.toContain("no bundled extension");
  });

  it("shows the error of a browser that did not start", () => {
    expect(view(info(), false, "Could not start Google Chrome.")).toContain("Could not start Google Chrome.");
  });
});
