import { afterEach, describe, expect, it } from "vite-plus/test";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { freePort, health, launch, type Launched } from "./harness";

const running: Launched[] = [];
const start = async (o: Parameters<typeof launch>[0] = {}) => {
  const l = await launch(o);
  running.push(l);
  return l;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
});

const SETUP_DONE = { setupDone: true, setupSkipped: false };

describe("desktop app", () => {
  it("first run: wizard, title, health at the port, token copy, quit", async () => {
    const { app, page, port, userData } = await start();
    expect(await page.title()).toBe("Speak Kit");
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.getTitle() === "Speak Kit")!
          .getTitle(),
      ),
    ).toBe("Speak Kit");

    await page.getByRole("heading", { name: "Welcome to Speak Kit" }).waitFor();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { name: "Get the speech model" }).waitFor();
    await page.getByRole("button", { name: "Continue" }).click();

    // The browser step: the extension pairs by itself, there is no token to copy.
    await page.getByRole("heading", { name: "Connect your browser" }).waitFor();
    expect(await page.getByRole("button", { name: "Copy", exact: true }).count()).toBe(0);
    const token = readFileSync(path.join(userData, "token"), "utf8").trim();
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    const h = await health(port);
    expect(h.app).toBe("speakkit");
    expect(h.engine.state).toBe("ready");
    const auth = (t?: string) =>
      fetch(`http://127.0.0.1:${port}/v1/auth/check`, {
        headers: t ? { Authorization: `Bearer ${t}`, Origin: "chrome-extension://abcdef" } : {},
      }).then((r) => r.status);
    expect(await auth(token)).toBe(204);
    expect(await auth("wrong")).toBe(404);

    await page.getByText("Connected", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Finish" }).click();
    await page.getByRole("heading", { name: "Home", exact: true }).waitFor();

    const proc = app.process();
    await app.close();
    await new Promise<void>((r) => (proc.exitCode !== null ? r() : proc.once("exit", () => r())));
    await expect(health(port)).rejects.toThrow();
  });

  it("voices: lists voices and previews one", async () => {
    const { page } = await start({ config: SETUP_DONE });
    await page.getByRole("link", { name: "Voices" }).click();
    const cards = page.locator("[data-voice]");
    await cards.first().waitFor();
    await page.getByRole("button", { name: /^More voices/ }).click();
    expect(await cards.count()).toBeGreaterThan(10);
    const heart = page.locator("[data-voice=af_heart]");
    expect(await heart.textContent()).toContain("Default");
    await heart.getByRole("button", { name: "Preview Heart" }).click();
    // Synthesis succeeded when no error notice shows up; the button returns to Preview when playback ends.
    await page.getByRole("button", { name: /^(Stop|Preview) Heart$/ }).waitFor();
    expect(await page.getByRole("alert").count()).toBe(0);
    await page.getByLabel("Search voices").fill("bella");
    await expect.poll(() => cards.count()).toBeLessThan(5);
    expect(await cards.first().textContent()).toMatch(/bella/i);
  });

  it("closing the window hides it to the tray; a second launch focuses the first", async () => {
    const first = await start({ config: SETUP_DONE });
    await first.page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await first.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === "Speak Kit")!
        .close(),
    );
    const visible = () => first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()));
    expect(await visible()).toBe(false);
    expect(await first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getTitle() === "Speak Kit").length)).toBe(1);
    expect((await health(first.port)).app).toBe("speakkit");

    // Same userData -> same single-instance lock: the second process quits and the first shows its window.
    const second = await launch({ userData: first.userData, port: first.port }).catch(() => null);
    await expect.poll(visible, { timeout: 15_000 }).toBe(true);
    await second?.cleanup();
  });

  it("falls back to the next free port", async () => {
    const busy = freePort();
    const blocker = net.createServer().listen(busy, "127.0.0.1");
    await new Promise((r) => blocker.once("listening", r));
    try {
      const { page } = await start({
        port: busy,
        config: SETUP_DONE,
      });
      await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
      expect((await health(busy + 1)).app).toBe("speakkit");
    } finally {
      blocker.close();
    }
  });

  it("a voice engine that failed to start does not trap the user: the app still opens", async () => {
    const { page, port } = await start({ config: SETUP_DONE, env: { SPEAKKIT_FAKE_STATE: "error" } });
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect((await health(port)).engine.state).toBe("error");
    await page.getByRole("link", { name: "Voices" }).click();
    await page.getByRole("heading", { name: "Voices", exact: true }).waitFor();
  });
});
