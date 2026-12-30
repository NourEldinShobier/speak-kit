import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { DEV_APP_ICON_PNG } from "./dev-icon-data";
import { APP_ICON_PNG } from "./icon-data";

const images = vi.hoisted(() => [] as { scaleFactor?: number | undefined; template: boolean; data: string; isEmpty: () => boolean }[]);
const hooks = vi.hoisted(() => ({ empty: false, warn: vi.fn(), created: undefined as ((e: unknown, w: { setIcon: (i: unknown) => void }) => void) | undefined }));
vi.mock("electron-log/main", () => ({ default: { warn: hooks.warn } }));
vi.mock("electron", () => ({
  app: { on: (_n: string, h: typeof hooks.created) => (hooks.created = h) },
  nativeImage: {
    createFromBuffer: (b: Buffer, o?: { scaleFactor?: number }) => {
      const data = b.toString("base64");
      const img = { scaleFactor: o?.scaleFactor, template: false, data, isEmpty: () => hooks.empty && data === DEV_APP_ICON_PNG, setTemplateImage: (t: boolean) => void (img.template = t) };
      images.push(img);
      return img;
    },
  },
}));

const load = async (platform: NodeJS.Platform) => {
  vi.resetModules();
  images.length = 0;
  hooks.empty = false;
  hooks.warn.mockClear();
  vi.stubGlobal("process", { ...process, platform });
  return await import("./icon");
};

describe("trayIcon", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("on macOS uses 2x menu-bar images, templates only for the plain states", async () => {
    const { trayIcon } = await load("darwin");
    for (const s of ["normal", "asleep", "working", "error", "paused", "attention"] as const) trayIcon(s);
    expect(images.map((i) => [i.scaleFactor, i.template])).toEqual([
      [2, true],
      [2, true],
      [2, false],
      [2, false],
      [2, false],
      [2, false],
    ]);
  });

  it("elsewhere uses the colour images at 1x", async () => {
    const { trayIcon } = await load("win32");
    trayIcon("normal");
    expect(images).toEqual([expect.objectContaining({ scaleFactor: undefined, template: false })]);
  });

  it("builds each state once", async () => {
    const { trayIcon } = await load("darwin");
    expect(trayIcon("normal")).toBe(trayIcon("normal"));
    expect(images).toHaveLength(1);
  });
});

describe("trayIcon dark taskbar variant", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("on Windows is a different image from the light one, built once each", async () => {
    const { trayIcon } = await load("win32");
    trayIcon("normal");
    trayIcon("normal", true);
    trayIcon("normal", true);
    trayIcon("normal");
    expect(images).toHaveLength(2);
    expect(images[0]!.data).not.toBe(images[1]!.data);
  });

  it("covers every state", async () => {
    const { trayIcon } = await load("win32");
    for (const s of ["normal", "asleep", "working", "error", "paused", "attention", "recording"] as const) trayIcon(s, true);
    expect(new Set(images.map((i) => i.data)).size).toBe(7);
  });
});

describe("dev icon", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the badged image in the dev app, the normal one otherwise", async () => {
    const { appIcon, enableDevIcons } = await load("win32");
    expect((appIcon() as unknown as { data: string }).data).toBe(APP_ICON_PNG);
    enableDevIcons();
    expect((appIcon() as unknown as { data: string }).data).toBe(DEV_APP_ICON_PNG);
  });

  it("falls back to the normal icon and warns once when the badged one will not decode", async () => {
    const { appIcon, enableDevIcons } = await load("win32");
    enableDevIcons();
    hooks.empty = true;
    expect((appIcon() as unknown as { data: string }).data).toBe(APP_ICON_PNG);
    appIcon();
    expect(hooks.warn).toHaveBeenCalledTimes(1);
    expect(hooks.warn).toHaveBeenCalledWith("evt icon.dev-fallback");
  });

  it("puts the icon on every window created, in the dev app", async () => {
    const { enableDevIcons } = await load("win32");
    enableDevIcons();
    const setIcon = vi.fn();
    hooks.created!({}, { setIcon });
    expect(setIcon).toHaveBeenCalledTimes(1);
  });
});
