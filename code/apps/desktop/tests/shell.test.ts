import { afterEach, describe, expect, it } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { health, launch, unloadEngine, type Launched } from "./harness";

const running: Launched[] = [];
const start = async (o: Parameters<typeof launch>[0] = {}) => {
  const l = await launch({ ...o, env: { SPEAKKIT_TEST: "1", ...o.env } });
  running.push(l);
  return l;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
});

const DONE = { setupDone: true, setupSkipped: false };
const shown = (l: Launched) => expect.poll(() => l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()))).toBe(true);
const box = async (l: Launched, sel: string) => (await l.page.locator(sel).first().boundingBox())!;

describe("shell", () => {
  it("measures: title bar 44, sidebar 248, search in the title bar, content panel 8 px from the right and bottom edges, no footer band", async () => {
    // Fixed at 100% scaling: at 150% Chromium snaps a 1px border to one device pixel and reports 0.666667px.
    const l = await start({ config: DONE, args: ["--force-device-scale-factor=1"] });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect((await box(l, ".sk-title")).height).toBe(44);
    expect((await box(l, ".sk-side")).width).toBe(248);
    await l.page.locator(".sk-title .sk-search").waitFor();
    const main = await box(l, ".sk-main");
    const inner = await l.page.evaluate(() => [innerWidth, innerHeight]);
    expect(main.x).toBe(248);
    expect(main.x + main.width).toBe(inner[0]! - 8);
    expect(main.y + main.height).toBe(inner[1]! - 8);
    // Panel: the same 1 px edge as buttons and fields.
    expect(await l.page.locator(".sk-main").evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("1px");
    // Sidebar: Menu title, Reading and Dictation groups and Settings at the foot; no New reading, Recent, Modes or Browser.
    const nav = l.page.getByRole("navigation", { name: "Main" });
    for (const n of ["Home", "Meetings", "Library", "Voices", "Dictation", "Vocabulary", "History", "Shortcuts", "Browser", "Privacy", "General"])
      expect(await nav.getByRole("link", { name: n }).count()).toBe(1);
    for (const n of ["New reading", "Engines", "Modes"]) expect(await nav.getByText(n, { exact: true }).count()).toBe(0);
    expect(await nav.getByText("Recent").count()).toBe(0);
    // A ready engine shows nothing in the title bar; the bell lives there.
    await l.page.getByTestId("title-engine-status").waitFor({ state: "detached" });
    expect(await l.page.getByRole("button", { name: "Notifications" }).count()).toBe(1);
    // The toggle switches to the 56 px rail and back; the menu never disappears.
    const toggle = l.page.getByRole("button", { name: "Menu", exact: true });
    await toggle.click();
    expect(await toggle.getAttribute("aria-expanded")).toBe("false");
    expect((await box(l, ".sk-side")).width).toBe(56);
    expect((await box(l, ".sk-main")).x).toBe(56);
    await toggle.click();
    expect((await box(l, ".sk-main")).x).toBe(248);
  });

  it("under 900 px the toggle opens the menu over the panel; Escape closes it and returns focus", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await l.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .setContentSize(720, 800),
    );
    await expect.poll(async () => (await box(l, ".sk-side")).width).toBe(56);
    const toggle = l.page.getByRole("button", { name: "Menu", exact: true });
    await toggle.click();
    expect((await box(l, ".sk-side")).width).toBe(248);
    expect((await box(l, ".sk-main")).x).toBe(56);
    await l.page.keyboard.press("Escape");
    expect((await box(l, ".sk-side")).width).toBe(56);
    expect(await toggle.evaluate((e) => e === document.activeElement)).toBe(true);
  });

  it("first run opens the 960x660 setup window with a 32 px title, three step chips, a 640 px column and a 64 px footer", async () => {
    const l = await start();
    await l.page.getByRole("heading", { name: "Welcome to Speak Kit" }).waitFor();
    expect(await l.page.evaluate(() => [innerWidth, innerHeight])).toEqual([960, 660]);
    expect((await box(l, ".sk-setup__head")).height).toBe(32);
    expect((await box(l, ".sk-setup__col")).width).toBe(640);
    expect((await box(l, ".sk-setup__foot")).height).toBe(64);
    expect(await l.page.locator(".sk-chip").count()).toBe(3);
    expect(await l.page.locator(".sk-chip__label").allTextContents()).toEqual(["Welcome", "Speech model", "Browser"]);
  });

  it("setup window: white page, unclipped card rings, a blue primary button of 32 px", async () => {
    const l = await start();
    await l.page.getByRole("heading", { name: "Welcome to Speak Kit" }).waitFor();
    const style = (sel: string, props: string[]) =>
      l.page
        .locator(sel)
        .first()
        .evaluate((e, ps) => ps.map((p) => getComputedStyle(e).getPropertyValue(p)), props);
    expect(await style(".sk-setup", ["background-color"])).toEqual(["rgb(255, 255, 255)"]);
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Get the speech model" }).waitFor();
    // The scroller spans the window and the column does not clip, so the ring of a card (1 px outside it) shows at both sides.
    expect(await style(".sk-setup__scroll", ["overflow-y"])).toEqual(["auto"]);
    expect(await style(".sk-setup__col", ["overflow-x", "overflow-y"])).toEqual(["visible", "visible"]);
    const [scroll, card] = [await box(l, ".sk-setup__scroll"), await box(l, ".sk-setup .lm-card")];
    expect([scroll.x < card.x - 1, scroll.x + scroll.width > card.x + card.width + 1, card.width]).toEqual([true, true, 640]); // RV27: the card is as wide as the hero above it
    const next = await box(l, ".sk-setup__foot .lm-btn--primary");
    expect(next.height).toBe(32);
    // Blue: the colour may be serialised as rgb, srgb or oklab, so read the pixel it paints.
    const [r, g, b] = await l.page.locator(".sk-setup__foot .lm-btn--primary").evaluate((e) => {
      const c = document.createElement("canvas").getContext("2d")!;
      c.fillStyle = getComputedStyle(e).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      return [...c.getImageData(0, 0, 1, 1).data];
    });
    expect(b! > 200 && r! < 90 && g! < 130).toBe(true);
  });

  it("the browser step connects by itself: only an authenticated call from the extension counts", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Connect your browser" }).waitFor();
    expect(await l.page.getByRole("button", { name: "Test connection" }).count()).toBe(0);
    expect(await l.page.getByText("Connects by itself.").count()).toBe(1);
    // A call without the token does not count.
    await fetch(`http://127.0.0.1:${l.port}/v1/auth/check`);
    await new Promise((r) => setTimeout(r, 500));
    expect(await l.page.getByText("Connected", { exact: true }).count()).toBe(0);
    const token = readFileSync(path.join(l.userData, "token"), "utf8").trim();
    await fetch(`http://127.0.0.1:${l.port}/v1/auth/check`, { headers: { Authorization: `Bearer ${token}`, Origin: "chrome-extension://abcdef" } });
    await l.page.getByText("Connected", { exact: true }).first().waitFor();
    expect(await l.page.getByRole("button", { name: "Finish" }).isEnabled()).toBe(true);
  });
});

describe("command palette", () => {
  it("Ctrl K opens it, typing filters, Enter runs, Escape closes", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await l.page.keyboard.press("Control+K");
    const input = l.page.getByRole("combobox", { name: "Search readings, voices, commands and settings" });
    await input.waitFor();
    expect(await l.page.getByRole("option").count()).toBe(3); // the three Recent defaults
    await input.fill("contrast");
    expect(await l.page.getByRole("option").count()).toBe(1);
    await l.page.keyboard.press("Enter");
    await l.page.getByRole("heading", { name: "Inside Speak Kit" }).waitFor();
    expect(await input.count()).toBe(0);
    // The title-bar search opens it too; voices are searchable; Escape closes.
    await l.page.getByRole("button", { name: /^Search/ }).click();
    await input.fill("bella");
    await l.page.getByRole("option", { name: /Bella/ }).waitFor();
    await l.page.keyboard.press("Escape");
    expect(await input.count()).toBe(0);
  });
});

describe("command palette states", () => {
  it("shows Best match, the count and Clear while searching, and the no-results state with chips", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await l.page.keyboard.press("Control+K");
    const input = l.page.getByRole("combobox", { name: "Search readings, voices, commands and settings" });
    await input.waitFor();
    // Opened without a query: no count, no Clear, no Best match.
    expect(await l.page.getByText("Best match", { exact: true }).count()).toBe(0);
    expect(await l.page.getByRole("button", { name: "Clear" }).count()).toBe(0);
    await input.fill("contrast");
    await l.page.getByText("Best match", { exact: true }).waitFor();
    expect(await l.page.getByText("1 result", { exact: true }).count()).toBe(1);
    await l.page.getByRole("button", { name: "Clear" }).click();
    expect(await input.inputValue()).toBe("");
    expect(await l.page.getByRole("button", { name: "Clear" }).count()).toBe(0);
    await input.fill("zzzzqqqq");
    await l.page.getByText("No matches for “zzzzqqqq”").waitFor();
    expect(await l.page.getByRole("option").count()).toBe(0);
    expect(await l.page.locator(".sk-pal__chip").count()).toBeGreaterThan(0);
  });

  it("arrow keys move the highlight and Enter runs the highlighted row; the run is remembered under Recent", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await l.page.keyboard.press("Control+K");
    const input = l.page.getByRole("combobox", { name: "Search readings, voices, commands and settings" });
    await input.waitFor();
    const active = () => input.getAttribute("aria-activedescendant");
    const first = await active();
    await l.page.keyboard.press("ArrowDown");
    const second = await active();
    expect(second).not.toBe(first);
    await l.page.keyboard.press("ArrowUp");
    expect(await active()).toBe(first);
    await l.page.keyboard.press("ArrowUp");
    expect(await active()).not.toBe(first); // wraps to the last row
    await l.page.keyboard.press("ArrowDown");
    await l.page.keyboard.press("Enter");
    const saved = await l.page.evaluate(() => JSON.parse(localStorage.getItem("speakkit.palette-recent") ?? "[]"));
    expect(saved).toHaveLength(1);
  });

  it("Tab stays inside the dialog and Escape closes it even after Tab", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await l.page.keyboard.press("Control+K");
    await l.page.getByRole("combobox", { name: "Search readings, voices, commands and settings" }).waitFor();
    for (let i = 0; i < 3; i++) {
      await l.page.keyboard.press("Tab");
      expect(await l.page.evaluate(() => !!document.activeElement?.closest(".sk-pal"))).toBe(true);
    }
    await l.page.keyboard.press("Escape");
    expect(await l.page.locator(".sk-pal").count()).toBe(0);
  });
});

describe("settings", () => {
  it("app text is not selectable; the reader text and inputs are", async () => {
    const l = await start({ config: DONE });
    const sel = (css: string) =>
      l.page
        .locator(css)
        .first()
        .evaluate((e) => getComputedStyle(e).userSelect);
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect(await sel("h1")).toBe("none");
    expect(await sel(".sk-side")).toBe("none");
    await l.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<input id="t"><div class="rd-text">x</div>'));
    expect(await sel("#t")).toBe("text");
    expect(await sel(".rd-text")).toBe("text");
  });

  it("every former settings page opens from the menu; Browser pairs by itself with no token to copy", async () => {
    const l = await start({ config: DONE });
    for (const name of ["General", "Shortcuts", "Privacy", "Browser"]) {
      await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
      await l.page.getByRole("heading", { name, level: 1 }).waitFor();
    }
    for (const gone of ["Copy", "Reveal", "Regenerate"]) expect(await l.page.getByRole("button", { name: gone, exact: true }).count()).toBe(0);
    expect(await l.page.getByLabel("Server port").count()).toBe(0);
    await l.page.getByRole("button", { name: "Copy folder path" }).click();
    // Storage lives on Privacy and storage.
    await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Privacy" }).click();
    await l.page.getByRole("heading", { name: "Privacy", level: 1 }).waitFor();
    // The General toggle is reachable by name.
    await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "General" }).click();
    expect(await l.page.getByRole("switch", { name: process.platform === "win32" ? "Start with Windows" : "Launch at login" }).count()).toBe(1);
  });

  it("the title bar shows no engine text: an unloaded voice engine wakes on play and only the tray tooltip says so", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", level: 1 }).waitFor();
    await unloadEngine(l);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await l.page.getByTestId("title-engine-status").count()).toBe(0);
    expect(await l.page.locator("[data-engine]").count()).toBe(0);
  });
});

describe("tray and lifecycle", () => {
  it("native tray menu is short, the icon follows engine state, Quit asks nothing while idle", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await unloadEngine(l);
    const hook = <T>(fn: string, ...a: unknown[]) => l.app.evaluate((_, [f, args]) => (globalThis as any).__speakkit[f as string](...(args as unknown[])) as T, [fn, a] as const);
    // The tray follows the engine a moment later, once the app has read the server's health again.
    await expect.poll(() => hook<string>("trayState")).toMatch(/^asleep\|/);
    const items = await hook<{ label: string; enabled: boolean; type: string }[]>("trayItems");
    // Dictation rows come and go with the OS and the dictation setting; the rest of the menu is fixed.
    const labels = items.filter((i) => i.type !== "separator").map((i) => i.label);
    expect(labels.filter((n) => !/^(Dictation|Hold |Paste last|Copy recent|Pause all shortcuts|Speech model)/.test(n))).toEqual(["Open Speak Kit", "General", "Check for updates", "Quit Speak Kit"]);
    expect(await hook<string>("trayState")).toMatch(/^asleep\|Speak Kit - Unloaded \(wakes on play\)$/);

    // Settings from the tray navigates, also while the window is hidden.
    await l.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .hide(),
    );
    await hook("clickTray", "General");
    await l.page.getByRole("heading", { name: "General", level: 1 }).waitFor();
    expect(
      await l.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.getTitle() === "Speak Kit")!
          .isVisible(),
      ),
    ).toBe(true);
    // Nothing is recording or exporting: Quit asks nothing and ends the app and its server.
    const proc = l.app.process();
    await hook("clickTray", "Quit Speak Kit");
    await new Promise<void>((r) => (proc.exitCode !== null ? r() : proc.once("exit", () => r())));
    expect(
      await l.page
        .getByRole("dialog")
        .count()
        .catch(() => 0),
    ).toBe(0);
    await expect(fetch(`http://127.0.0.1:${l.port}/v1/health`)).rejects.toThrow();
  });

  it("speakkit://pair from a second launch focuses the hidden first instance on the Browser page", async () => {
    const first = await start({ config: DONE });
    await first.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await shown(first); // a close before the window was shown is ignored
    await first.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .close(),
    );
    const visible = () => first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()));
    expect(await visible()).toBe(false);
    const second = await launch({ userData: first.userData, port: first.port, args: ["speakkit://pair"] }).catch(() => null);
    await expect.poll(visible, { timeout: 10_000 }).toBe(true);
    await first.page.getByRole("heading", { name: "Browser", exact: true, level: 1 }).waitFor();
    // An unknown link only focuses.
    await first.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .hide(),
    );
    await launch({ userData: first.userData, port: first.port, args: ["speakkit://evil"] }).catch(() => null);
    await expect.poll(visible, { timeout: 10_000 }).toBe(true);
    await second?.cleanup();
  });

  it("a hidden window stops polling health; showing it resumes", async () => {
    const l = await start({ config: DONE });
    await l.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await shown(l);
    // The engine's own load events fetch health once; wait for them to end.
    await expect.poll(async () => (await health(l.port)).engine.state).toBe("ready");
    await new Promise((r) => setTimeout(r, 1500));
    // Count /v1/health requests seen by the server through node's request channel.
    await l.app.evaluate(() => {
      const dc = process.getBuiltinModule("node:diagnostics_channel");
      const g = globalThis as any;
      g.__hits = 0;
      dc.subscribe("http.server.request.start", (m: any) => {
        if (m.request.url === "/v1/health") g.__hits++;
      });
    });
    const count = () => l.app.evaluate(() => (globalThis as any).__hits as number);
    await l.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .hide(),
    );
    await new Promise((r) => setTimeout(r, 300));
    const a = await count();
    await new Promise((r) => setTimeout(r, 6500));
    expect(await count()).toBe(a);
    await l.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .show(),
    );
    await expect.poll(count, { timeout: 5000 }).toBeGreaterThan(a);
    expect(await l.page.evaluate(() => document.hidden)).toBe(false);
  }, 30_000);
});
