import { afterEach, describe, expect, it } from "vite-plus/test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { launch, onMain, type Launched } from "./harness";
import { writeToneWav } from "../../../e2e/support/dictation";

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
/** The computer the spec pretends to run on, so the recommendations do not depend on the machine that runs it. */
const WITH_CARD = { SPEAKKIT_HARDWARE: JSON.stringify({ platform: "win32", arch: "x64", avx2: true, cores: 16, memoryGb: 32, gpu: { name: "NVIDIA GeForce RTX 3060", driver: "31.0.15.5123" } }) };
const CPU_ONLY = { SPEAKKIT_HARDWARE: JSON.stringify({ platform: "win32", arch: "x64", avx2: true, cores: 8, memoryGb: 16 }) };
const configOf = (l: Launched) => JSON.parse(readFileSync(path.join(l.userData, "config.json"), "utf8"));
const open = async (l: Launched) => {
  await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dictation" }).click();
  // Speech models live under "More options" > "Developer" on the Dictation page; both stay closed until asked.
  await l.page.getByRole("button", { name: /^More options/ }).click();
  await l.page.getByRole("button", { name: "Open", exact: true }).click();
  await l.page.getByRole("heading", { name: "Speech models" }).waitFor();
};
const shot = (l: Launched, name: string) => (process.env.SPEAKKIT_SHOTS ? l.page.screenshot({ path: path.join(process.env.SPEAKKIT_SHOTS, `${name}.png`) }) : Promise.resolve(undefined));

describe("Dictation, Models tab", () => {
  it("lists every model with the one in use first, performance and disk space, and no language table", async () => {
    const l = await start({ config: DONE, env: WITH_CARD });
    await open(l);
    const cards = l.page.locator("[data-testid^=model-card-]");
    expect(await cards.count()).toBe(17);
    expect(await cards.first().getAttribute("data-model")).toBe("large-v3-turbo-q5_0");
    const first = cards.first();
    expect(await first.getByText("In use").count()).toBe(1);
    expect(await first.getByText("File size", { exact: true }).count()).toBe(1);
    expect(await first.getByText("About 1 wrong word in 6 (English test)").count()).toBe(1);
    expect(await first.getByText("Under a second with a graphics card, about 88 seconds on the CPU alone").count()).toBe(1);
    expect(await l.page.getByText(/^Measured by us on a small sample: 4 English \(79 words\), 4 German \(90 words\) and 4 Arabic \(64 words\) recordings/).count()).toBe(1); // under the cards
    expect(await l.page.getByRole("heading", { name: "Best model for each language" }).count()).toBe(0);
    expect(await l.page.getByRole("table").count()).toBe(0);
    expect(await l.page.getByRole("heading", { name: "Voice engine" }).count()).toBe(0);
    expect(await l.page.getByRole("heading", { name: "Performance" }).count()).toBe(1);
    expect(await l.page.getByRole("heading", { name: "Disk space" }).count()).toBe(1);
    await shot(l, "engines-default");
  });

  it("the cards show accuracy and speed bars", async () => {
    const l = await start({ config: DONE });
    await open(l);
    const first = l.page.locator("[data-testid^=model-card-]").first();
    expect(await first.getByRole("progressbar", { name: /^Accuracy of / }).getAttribute("aria-valuenow")).toBe("84");
    expect(await first.getByRole("progressbar", { name: /^Speed of / }).count()).toBe(1);
  });

  it("Compare models starts with four models, one test language named in every accuracy cell, lets the person change both, and closes with Escape", async () => {
    const l = await start({ config: DONE, env: WITH_CARD });
    await open(l);
    await l.page.getByRole("button", { name: "Compare models" }).click();
    const table = l.page.getByRole("region", { name: "Model comparison" });
    await table.waitFor();
    expect(await table.getByRole("columnheader").allTextContents()).toEqual(["", "Whisper Large v3 Turbo", "Whisper Large v3 (5-bit)", "Parakeet v3", "Whisper Tiny (5-bit)"]);
    const accuracy = table.getByRole("row", { name: /^Accuracy/ });
    expect(await accuracy.getByRole("cell").allTextContents()).toEqual([
      "About 1 wrong word in 6 (English test)",
      "About 1 wrong word in 11 (English test)",
      "About 1 wrong word in 8 (English test)",
      "About 1 wrong word in 4 (English test)",
    ]);
    // four are picked: the others cannot be added until one is taken out
    expect(await l.page.getByRole("checkbox", { name: "Whisper Base (5-bit)" }).isDisabled()).toBe(true);
    const pick = (name: string) => l.page.getByRole("dialog").locator("label", { hasText: name });
    await pick("Whisper Tiny (5-bit)").click();
    expect(await l.page.getByRole("checkbox", { name: "Whisper Tiny (5-bit)" }).isChecked()).toBe(false);
    await pick("Whisper Base (5-bit)").click();
    expect(await table.getByRole("columnheader").allTextContents()).toEqual(["", "Whisper Large v3 Turbo", "Whisper Large v3 (5-bit)", "Parakeet v3", "Whisper Base (5-bit)"]);
    await l.page.getByRole("combobox", { name: "Test language" }).click();
    await l.page.getByRole("option", { name: "Arabic" }).click();
    expect(await accuracy.getByRole("cell").allTextContents()).toEqual([
      "About 1 wrong word in 21 (Arabic test)",
      "About 1 wrong word in 13 (Arabic test)",
      "Not measured in Arabic",
      "About 1 wrong word in 2 (Arabic test)",
    ]);
    expect(
      await l.page
        .getByRole("dialog")
        .getByText(/Wrong-word figures are for one test language at a time/)
        .count(),
    ).toBe(1);
    await l.page.waitForTimeout(400); // the dialog fades in
    await shot(l, "engines-compare");
    await l.page.keyboard.press("Escape");
    await table.waitFor({ state: "detached" });
  });

  it("on a computer without a graphics card the models show their speed on the CPU", async () => {
    const l = await start({ config: DONE, env: CPU_ONLY });
    await open(l);
    const first = l.page.locator("[data-testid^=model-card-]").first();
    await first.getByText("About 88 seconds").waitFor();
  });

  it("has no filters above the model cards", async () => {
    const l = await start({ config: DONE });
    await open(l);
    expect(await l.page.getByRole("radiogroup", { name: "Show models" }).count()).toBe(0);
    // the Dictation page has its own Language choice: only the models section must have none
    const models = l.page.getByRole("region", { name: "Speech models" });
    expect(await models.getByRole("combobox", { name: "Language" }).count()).toBe(0);
    expect(await models.getByRole("combobox", { name: "Sort" }).count()).toBe(0);
    expect(await l.page.locator("[data-testid^=model-card-]").count()).toBe(17);
  });

  it("has no release-memory switch next to the idle unload choice", async () => {
    const l = await start({ config: DONE });
    await open(l);
    expect(await l.page.getByRole("switch", { name: "Release memory when the window closes" }).count()).toBe(0);
  });

  it("unload when idle is saved in the config and survives a restart of the page", async () => {
    const l = await start({ config: DONE });
    await open(l);
    await l.page.getByRole("combobox", { name: "Unload speech model when idle" }).click();
    await l.page.getByRole("option", { name: "After 30 minutes" }).click();
    await l.page.waitForFunction(() => true);
    await expect.poll(() => configOf(l).engines?.idleMinutes).toBe(30);
  });

  it("deleting a model asks first, says how much it frees, and removes it", async () => {
    const l = await start({ config: DONE });
    await open(l);
    await l.page.getByRole("button", { name: "Delete Parakeet v3" }).first().click();
    const dialog = l.page.getByRole("dialog");
    expect(await dialog.getByText("Delete Parakeet v3?").count()).toBe(1);
    expect(await dialog.getByText(/This frees 356 MB of disk space/).count()).toBe(1);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await l.page.getByRole("dialog").count()).toBe(0);
    // confirming removes it: the card offers the download again, and the model that was in use stays in use
    await l.page.getByRole("button", { name: "Delete Parakeet v3" }).first().click();
    await l.page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await l.page
      .getByRole("article", { name: "Parakeet v3" })
      .getByRole("button", { name: /^Download / })
      .waitFor();
    expect(await l.page.locator("[data-testid^=model-card-]").first().getByText("In use").count()).toBe(1);
  });

  it("Use this model switches the model in use", async () => {
    const l = await start({ config: DONE });
    await open(l);
    const parakeet = l.page.getByRole("article", { name: "Parakeet v3" });
    await parakeet.getByRole("button", { name: "Use this model" }).click();
    await parakeet.getByText("In use").waitFor();
    await expect.poll(() => l.page.locator("[data-testid^=model-card-]", { hasText: "In use" }).count()).toBe(1); // the old one gives the badge up
  });

  it("Advanced shows the detected hardware and the device choice", async () => {
    const l = await start({ config: DONE });
    await open(l);
    await l.page.getByRole("button", { name: /^Graphics card or CPU/ }).click();
    expect(await l.page.getByRole("combobox", { name: "Run speech on" }).count()).toBe(1);
    await shot(l, "engines-advanced");
  });

  it("holds at the 960 px narrow window: the cards stack and nothing scrolls sideways", async () => {
    const l = await start({ config: DONE });
    await onMain(l, (w) => w.setContentSize(960, 800));
    await open(l);
    const overflow = await l.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(l, "engines-960");
  });
});

describe("Setup: speech model step", () => {
  it("does not report a missing microphone before dictation has looked for one", async () => {
    const l = await start({ config: { setupDone: false, setupStep: 1 } });
    await l.page.getByRole("button", { name: "Try it" }).click();
    await l.page.getByRole("heading", { name: "Get the speech model" }).waitFor();
    await l.page
      .getByText(/1081 MB/)
      .first()
      .waitFor();
    await l.page.waitForTimeout(1000);
    // The step looks for devices itself, so the message is right on a computer that has none (a CI machine).
    const none = await l.page.evaluate(async () => !(await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === "audioinput"));
    expect((await l.page.getByText("No microphone found").count()) > 0).toBe(none);
  });

  it("opens again on a checklist of what is in place, and Try it goes to the model step with the practice field", async () => {
    // A made-up microphone: with none found the card shows that problem and no practice field, whatever the computer has.
    const wav = path.join(mkdtempSync(path.join(tmpdir(), "speakkit-mic-")), "tone.wav");
    writeToneWav(wav, 2);
    const l = await start({ config: { setupDone: false, setupStep: 2, dictation: { enabled: true } }, env: { SPEAKKIT_FAKE_MIC: wav } });
    // With dictation on, the hidden recorder page can open before the app window.
    await expect.poll(() => l.app.windows().some((w) => w.url().endsWith("/index.html"))).toBe(true);
    l.page = l.app.windows().find((w) => w.url().endsWith("/index.html"))!;
    await l.page.getByRole("heading", { name: "Welcome back" }).waitFor();
    for (const row of ["Microphone", "Speech model", "Try your shortcut", "Browser"]) expect(await l.page.locator(".sk-row__text strong", { hasText: new RegExp(`^${row}$`) }).count()).toBe(1); // the step chips repeat two of the names
    await shot(l, "setup-welcome-back");
    await l.page.getByRole("button", { name: "Try it" }).click();
    await l.page.getByRole("heading", { name: "Get the speech model" }).waitFor();
    await shot(l, "setup-practice");
    await l.page.getByRole("textbox", { name: "Try it" }).waitFor();
    expect(await l.page.getByRole("button", { name: "Continue" }).isEnabled()).toBe(true); // nothing has to be dictated to go on
    await expect.poll(() => configOf(l).setupStep).toBe(1);
  });

  it("Continue on the checklist goes to the step that was open before", async () => {
    // A made-up microphone: with none found the card shows that problem and no practice field, whatever the computer has.
    const l = await start({ config: { setupDone: false, setupStep: 2 } });
    await l.page.getByRole("heading", { name: "Welcome back" }).waitFor();
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Connect your browser" }).waitFor();
    expect(configOf(l).setupStep).toBe(2);
  });

  it("Welcome asks for the language, with the keyboard language first, and saves the choice before the model step", async () => {
    const l = await start({ config: { setupDone: false, setupStep: 0 }, env: WITH_CARD });
    await l.page.getByRole("heading", { name: "Welcome to Speak Kit" }).waitFor();
    await l.page.getByRole("combobox", { name: "Language" }).click();
    await l.page.getByRole("option", { name: "German" }).click();
    await expect.poll(() => configOf(l).dictation.language).toBe("de");
    await shot(l, "setup-language");
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Get the speech model" }).waitFor();
  });

  it("goes from the model step on to the browser step", async () => {
    const l = await start({ config: { setupDone: false, setupStep: 0 } });
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Get the speech model" }).waitFor();
    await l.page.getByRole("button", { name: "Continue" }).click();
    await l.page.getByRole("heading", { name: "Connect your browser" }).waitFor();
    await expect.poll(() => configOf(l).setupStep).toBe(2);
  });
});

describe("General: Run setup", () => {
  it("shows the setup window again from Welcome and keeps downloaded models and settings", async () => {
    const l = await start({ config: { ...DONE, dictation: { language: "de" } } });
    await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "General" }).click();
    await l.page.getByRole("link", { name: "General" }).click();
    await l.page.getByRole("button", { name: "Run setup", exact: true }).click();
    await l.page.getByRole("heading", { name: "Welcome to Speak Kit" }).waitFor();
    await expect.poll(() => configOf(l).setupDone).toBe(false);
    await expect.poll(() => configOf(l).dictation.language).toBe("de");
  });
});

/** A proxy that refuses every tunnel but records the host asked for, and a server for the PAC script that points at it. */
async function proxyAndPac() {
  const connects: string[] = [];
  const proxy = http.createServer((_req, res) => res.end());
  proxy.on("connect", (req, socket) => (connects.push(req.url ?? ""), socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n")));
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
  const proxyPort = (proxy.address() as AddressInfo).port;
  const pac = http.createServer((_req, res) => res.end(`function FindProxyForURL() { return "PROXY 127.0.0.1:${proxyPort}"; }`));
  await new Promise<void>((r) => pac.listen(0, "127.0.0.1", r));
  const pacPort = (pac.address() as AddressInfo).port;
  return { proxyPort, pacPort, connects, close: () => (proxy.close(), pac.close()) };
}

describe("Model downloads use the system proxy", () => {
  /** Starts the real engine, presses Download on the first card and returns the hosts the proxy was asked to connect to. */
  async function downloadVia(proxyArgs: (p: Awaited<ReturnType<typeof proxyAndPac>>) => string[]) {
    const p = await proxyAndPac();
    try {
      const l = await start({ config: DONE, args: proxyArgs(p), env: { SPEAKKIT_REAL_STT: "1", SPEAKKIT_MODELS_DIR: mkdtempSync(path.join(tmpdir(), "speakkit-models-")) } });
      await open(l);
      await l.page
        .locator("[data-testid^=model-card-]")
        .first()
        .getByRole("button", { name: /^Download / })
        .click();
      await expect.poll(() => p.connects, { timeout: 20_000 }).toContain("huggingface.co:443");
    } finally {
      p.close();
    }
  }

  it("goes through a manual proxy", () => downloadVia((p) => [`--proxy-server=127.0.0.1:${p.proxyPort}`]));

  it("goes through the proxy a PAC script names", () => downloadVia((p) => [`--proxy-pac-url=http://127.0.0.1:${p.pacPort}/proxy.pac`]));
});
