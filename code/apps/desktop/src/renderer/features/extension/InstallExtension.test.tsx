import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { ExtensionInfo } from "../../../shared/ipc";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { InstallView } from "./InstallExtension";

const info = (over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({
  ready: true,
  failed: false,
  folder: "C:\\Users\\a\\AppData\\Local\\SpeakKit\\extension",
  browsers: [{ id: "chrome", name: "Google Chrome" }],
  selected: "chrome",
  connected: false,
  ...over,
});
const view = (i: ExtensionInfo, connected = false, error: string | null = null) =>
  renderToStaticMarkup(
    <InstallView info={i} connected={connected} browser={i.selected} error={error} onPick={() => {}} onOpen={() => {}} onOpenBrowser={() => {}} onCopy={() => {}} onShow={() => {}} />,
  );

describe("InstallView", () => {
  it("shows the actions, the three steps with the folder, and nothing draggable", () => {
    const html = view(info());
    for (const text of ["Open extensions page", "Copy the address", "chrome://extensions", "Copy folder path", "Show path", "Developer mode", "Load unpacked", "SpeakKit\\extension"])
      expect(html).toContain(text);
    expect(html).not.toContain("draggable");
    expect(html).not.toContain("extension-drag");
  });

  it("once the extension has called, shows how to pin it and keeps the steps behind a button", () => {
    const html = view(info(), true);
    for (const text of ["Your browser is connected", "puzzle icon", "Show setup steps", "Set up"]) expect(html).toContain(text);
    expect(html).not.toContain("Load unpacked</span>");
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

describe("browser rows", () => {
  const two = {
    browsers: [
      { id: "chrome", name: "Google Chrome" },
      { id: "edge", name: "Microsoft Edge" },
    ],
    statuses: [
      { id: "chrome", state: "up-to-date" as const },
      { id: "edge", state: "needs-click" as const, step: "reload-extension" as const },
    ],
  };
  it("shows a plain state per browser and one button, with its step, only where a click is needed", () => {
    const html = view(info(two));
    for (const text of ["Google Chrome", "Up to date", "Microsoft Edge", "Needs one click", "click the reload icon on Speak Kit"]) expect(html).toContain(text);
    expect(html.match(/Open extensions page/g)).toHaveLength(2); // the install section and Edge's row
  });
  it("updating and not installed need no button; an unnamed browser reads Another browser", () => {
    const html = view(
      info({
        ...two,
        statuses: [
          { id: "chrome", state: "updating" },
          { id: "edge", state: "not-installed" },
          { id: "other", state: "up-to-date" },
        ],
      }),
    );
    for (const text of ["Updating", "Updating by itself", "Not installed", "Another browser"]) expect(html).toContain(text);
    expect(html.match(/Open extensions page/g)).toHaveLength(1);
  });
  it("shows no rows before any browser has the extension, and says when the folder could not be replaced", () => {
    expect(view(info({ ...two, statuses: [{ id: "chrome", state: "not-installed" }] }))).not.toContain("browser-rows");
    expect(view(info({ stale: "EBUSY" }))).toContain("could not be updated");
  });
});

describe("the generic browser row", () => {
  it("that needs a click has its own button, opening the picked browser's extensions page", () => {
    const html = view(
      info({
        browsers: [
          { id: "chrome", name: "Google Chrome" },
          { id: "edge", name: "Microsoft Edge" },
        ],
        statuses: [
          { id: "chrome", state: "not-installed" },
          { id: "edge", state: "not-installed" },
          { id: "other", state: "needs-click", step: "reload-extension" },
        ],
      }),
    );
    expect(html).toContain("Another browser");
    expect(html.match(/Open extensions page/g)).toHaveLength(2);
  });
});
