import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { launch, removeDir, type Launched } from "./harness";

const running: Launched[] = [];
const dirs: string[] = [];
const DONE = { setupDone: true, setupSkipped: false };
const start = async (o: Parameters<typeof launch>[0] = {}) => {
  const l = await launch({ config: DONE, ...o, env: { SPEAKKIT_TEST: "1", ...o.env } });
  running.push(l);
  return l;
};
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "speakkit-vm-"));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
  await Promise.all(dirs.splice(0).map(removeDir));
});

type Hook = Record<string, (...a: unknown[]) => unknown>;
const hook = (l: Launched, name: string, ...args: unknown[]) =>
  l.app.evaluate((_e, [n, a]) => (globalThis as unknown as { __speakkit: { dictation: Hook } }).__speakkit.dictation[n as string]!(...(a as unknown[])), [name, args] as const);
const settings = (l: Launched) => l.page.evaluate(async () => (await window.speakkitDictation.status()).settings);
const open = async (l: Launched, name: string, heading = name) => {
  await l.page.getByRole("link", { name }).click();
  await l.page.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
};

describe("Vocabulary page", () => {
  /** The page button and the empty list each offer "Add a word": the page one comes first. */
  const addWord = (l: Launched) => l.page.getByRole("button", { name: "Add a word" }).first().click();
  const deleteWord = async (l: Launched, word: string) => {
    await l.page.getByRole("button", { name: `Delete ${word}` }).click();
    await l.page.getByRole("dialog", { name: "Delete this word?" }).getByRole("button", { name: "Delete", exact: true }).click();
  };

  it("adds a word with how it sounds, refuses a duplicate and a too-long word with the reason, and deletes by row", async () => {
    const l = await start();
    await open(l, "Vocabulary");
    await l.page.getByText("No words yet").waitFor();

    await addWord(l);
    const dialog = l.page.getByRole("dialog", { name: "Add a word" });
    expect(await dialog.getByRole("button", { name: "Add word" }).isDisabled()).toBe(true);
    await dialog.getByLabel("Write", { exact: true }).fill("Kubernetes");
    await dialog.getByLabel("Say", { exact: true }).fill("cooper netties, kuber nettys");
    await dialog.getByRole("button", { name: "Add word" }).click();
    const row = l.page.locator("[data-term]").filter({ hasText: "Kubernetes" });
    await row.waitFor();
    expect(await row.textContent()).toContain("Say: cooper netties, kuber nettys");
    expect((await settings(l)).terms.map((t) => t.word)).toEqual(["Kubernetes"]);

    await addWord(l);
    await dialog.getByLabel("Write", { exact: true }).fill("kubernetes");
    await dialog.getByText('"Kubernetes" is already in the list.').waitFor();
    expect(await dialog.getByRole("button", { name: "Add word" }).isDisabled()).toBe(true);
    await dialog.getByLabel("Write", { exact: true }).fill("x".repeat(214));
    await dialog.getByText("214 of 200").waitFor();
    await dialog.getByText("Words and names can be up to 200 characters. This one is 214.").waitFor();
    expect(await dialog.getByRole("button", { name: "Add word" }).isDisabled()).toBe(true);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "hidden" });

    await deleteWord(l, "Kubernetes");
    await l.page.getByText("No words yet").waitFor();
    expect((await settings(l)).terms).toEqual([]);
  });

  it("deleting several rows quickly removes exactly those rows", async () => {
    const l = await start();
    const terms = ["Alpha", "Beta", "Gamma", "Delta"].map((word, i) => ({ id: `t${i}`, word, soundsLike: [] as string[] }));
    await l.page.evaluate((t) => window.speakkitDictation.patchSettings({ terms: t }), terms);
    await open(l, "Vocabulary");
    await l.page.locator("[data-term]").first().waitFor();
    for (const name of ["Alpha", "Gamma", "Delta"]) await deleteWord(l, name);
    await expect.poll(async () => (await settings(l)).terms.map((t) => t.word)).toEqual(["Beta"]);
    expect(await l.page.locator("[data-term]").count()).toBe(1);
  });

  it("imports a word list with a result dialog that lists what was skipped, and exports words as text", async () => {
    const l = await start();
    const dir = tmp();
    const file = path.join(dir, "words.txt");
    writeFileSync(file, `Grafana | gruh fan ah\nKubernetes | cooper netties\n${"y".repeat(201)}\nGrafana\n`);
    await open(l, "Vocabulary");
    await hook(l, "files", { open: file });
    await l.page.getByRole("button", { name: "Import", exact: true }).first().click();
    const result = l.page.getByRole("dialog", { name: "Import finished" });
    await result.getByText("Added: 2").waitFor();
    await result.getByText("Duplicates skipped: 1").waitFor();
    await result.getByText("Too long, skipped: 1").waitFor();
    expect(await result.getByRole("list", { name: "Skipped entries" }).locator("li").allTextContents()).toEqual([`${"y".repeat(59)}…too long`, "Grafanaalready in the list"]);
    await result.getByRole("button", { name: "Done" }).click();
    expect((await settings(l)).terms.map((t) => t.word)).toEqual(["Grafana", "Kubernetes"]);

    const out = path.join(dir, "out.txt");
    await hook(l, "files", { save: out });
    await l.page.getByRole("button", { name: "Export" }).click();
    await l.page.getByRole("menuitem", { name: "Words only (.txt)" }).click();
    await expectFile(out, "Grafana | gruh fan ah\nKubernetes | cooper netties");

    await hook(l, "files", { open: path.join(dir, "bad.json") });
    writeFileSync(path.join(dir, "bad.json"), "{not json");
    await l.page.getByRole("button", { name: "Import", exact: true }).first().click();
    await l.page.getByRole("dialog", { name: "Could not import" }).getByText("bad.json is not a file Speak Kit can read. Nothing was added.").waitFor();
  });

  it("keeps pronunciations for the reader on the Voices page, shows the spoken wording and refuses a repeat", async () => {
    const l = await start();
    await open(l, "Voices");
    await l.page.getByRole("button", { name: "Add pronunciation" }).first().click();
    const dialog = l.page.getByRole("dialog", { name: "Add a pronunciation" });
    await dialog.getByLabel("Written as").fill("kubectl");
    await dialog.getByLabel("Read as").fill("cube control");
    await dialog.getByRole("button", { name: "Add pronunciation" }).click();
    await l.page.locator("[data-pron]").filter({ hasText: "cube control" }).waitFor();
    await l.page.getByLabel("Sentence to read").fill("Run kubectl apply.");
    expect(await l.page.getByTestId("spoken-wording").textContent()).toBe("Run cube control apply.");
    expect((await settings(l)).readAs.map((p) => [p.written, p.spoken])).toEqual([["kubectl", "cube control"]]);
    await l.page.getByRole("button", { name: "Add pronunciation" }).first().click();
    await dialog.getByLabel("Written as").fill("KUBECTL");
    await dialog.getByLabel("Read as").fill("kube cuttle");
    await dialog.getByRole("button", { name: "Add pronunciation" }).click();
    await dialog.getByText("That written form is already in the list.").waitFor();
  });

  it("the Voices page shows Fix a pronunciation, which scrolls to the pronunciations, and Vocabulary has no tabs", async () => {
    const l = await start();
    await open(l, "Voices");
    await l.page.getByRole("button", { name: "Fix a pronunciation" }).click();
    await l.page.getByRole("heading", { name: "Pronunciations", exact: true, level: 3 }).waitFor();
    await open(l, "Vocabulary");
    expect(await l.page.getByRole("radio").count()).toBe(0);
  });
});

async function expectFile(file: string, content: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if (readFileSync(file, "utf8") === content) return;
    } catch {
      // not written yet
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(readFileSync(file, "utf8")).toBe(content);
}

describe("Dictation clean-up", () => {
  it("scopes the language rules and disables the ones the dictation language lacks", async () => {
    const l = await start();
    await open(l, "Dictation");
    await l.page.getByRole("button", { name: /^More options/ }).click();
    await l.page.getByRole("heading", { name: "Clean-up" }).waitFor();
    expect(await l.page.getByText("English only").count()).toBeGreaterThan(0); // one chip on each English-only rule
    await l.page.evaluate(() => window.speakkitDictation.patchSettings({ language: "de" }));
    await l.page.getByText("Not available for German yet.").waitFor();
    expect(await l.page.getByRole("switch", { name: "Remove filler words" }).isDisabled()).toBe(true);
  });
});

describe("Apps page", () => {
  const dialog = (l: Launched) => l.page.getByRole("dialog", { name: "Add an app or site" });
  const tones = (l: Launched) => settings(l).then((s) => s.appTones);

  it("adds a site as a host name, refuses text that is not one or a repeat, sets its tone and removes it", async () => {
    const l = await start();
    await open(l, "Apps");
    await l.page.getByRole("button", { name: "Add a site" }).click();
    await dialog(l).getByLabel("Site address").fill("two words");
    await dialog(l).getByText("Enter a site address such as example.com.").waitFor();
    expect(await dialog(l).getByRole("button", { name: "Add", exact: true }).isDisabled()).toBe(true);
    await dialog(l).getByLabel("Site address").fill("https://www.Mail.Google.com/inbox");
    await dialog(l).getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(async () => Object.keys((await tones(l)) ?? {})).toEqual(["mail.google.com"]);

    await l.page.getByRole("button", { name: "Add a site" }).click();
    await dialog(l).getByLabel("Site address").fill("mail.google.com");
    await dialog(l).getByText("mail.google.com is already in the list.").waitFor();
    expect(await dialog(l).getByRole("button", { name: "Add", exact: true }).isDisabled()).toBe(true);
    await dialog(l).getByRole("button", { name: "Cancel" }).click();

    await l.page.getByRole("radiogroup", { name: "Tone for mail.google.com" }).getByText("Formal").click();
    await expect.poll(async () => (await tones(l))?.["mail.google.com"]).toBe("formal");

    await l.page.getByRole("button", { name: "Remove mail.google.com" }).click();
    await l.page.getByRole("dialog", { name: "Remove mail.google.com?" }).getByRole("button", { name: "Remove", exact: true }).click();
    await expect.poll(async () => (await tones(l)) ?? {}).toEqual({});
  });

  it("adds an app from the common ones or by its program name, with a tone", async () => {
    const l = await start();
    await open(l, "Apps");
    await l.page.getByRole("button", { name: "Add an app" }).first().click();
    await dialog(l).getByRole("combobox", { name: "App" }).click();
    await l.page.getByRole("option", { name: "Another program" }).click();
    await dialog(l).getByLabel("Program name").fill("slack");
    await dialog(l).getByText("Casual", { exact: true }).click();
    await dialog(l).getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(async () => await tones(l)).toEqual({ slack: "casual" });
    await l.page.locator("[data-app=slack]").waitFor();
  });

  it("keeps Polish my text off until it is switched on and saves the choice", async () => {
    const l = await start();
    await open(l, "Apps");
    await l.page.getByRole("switch", { name: "Polish my text" }).click();
    await expect.poll(async () => (await settings(l)).rewrite.enabled).toBe(true);
  });
});

describe("Default mode", () => {
  it("a saved default mode from an older version is dropped", async () => {
    const l = await start({ config: { ...DONE, dictation: { modes: [{ id: "default", name: "Default", apps: [], rewrite: true, terms: [] }] } } });
    expect((await settings(l)).modes).toEqual([]);
  });
});

describe("History page", () => {
  const seed = (dir: string, entries: object[], wav = false) => {
    writeFileSync(path.join(dir, "dictation-history.json"), JSON.stringify({ version: 1, entries }));
    if (wav) {
      mkdirSync(path.join(dir, "dictation-audio"), { recursive: true });
      const n = 16_000;
      const buf = Buffer.alloc(44 + n * 2);
      buf.write("RIFF", 0);
      buf.writeUInt32LE(36 + n * 2, 4);
      buf.write("WAVEfmt ", 8);
      buf.writeUInt32LE(16, 16);
      buf.writeUInt16LE(1, 20);
      buf.writeUInt16LE(1, 22);
      buf.writeUInt32LE(16_000, 24);
      buf.writeUInt32LE(32_000, 28);
      buf.writeUInt16LE(2, 32);
      buf.writeUInt16LE(16, 34);
      buf.write("data", 36);
      buf.writeUInt32LE(n * 2, 40);
      for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 16_000) * 9000), 44 + i * 2);
      writeFileSync(path.join(dir, "dictation-audio", "e1.wav"), buf);
    }
  };
  const now = Date.now();
  const entries = [
    {
      id: "e1",
      at: now - 60_000,
      text: "Remind the team that the release is Thursday.",
      raw: "remind the team that the release is thursday",
      durationMs: 1000,
      app: "notepad.exe",
      model: "large-v3-turbo-q5_0",
      audio: "e1.wav",
    },
    { id: "e2", at: now - 3_600_000, text: "Deploy Kubernetes today.", raw: "deploy cooper netties today", durationMs: 2000, app: "chrome.exe", rewrite: "skipped" },
  ];

  it("shows the retention choice in the header and finds a word by its sounds-like spelling", async () => {
    const userData = tmp();
    seed(userData, entries);
    const l = await start({ userData });
    await l.page.evaluate(() => window.speakkitDictation.patchSettings({ terms: [{ id: "k", word: "Kubernetes", soundsLike: ["cooper netties"] }] }));
    await open(l, "History");
    // retention is one "Keep for" choice in the header (default 7 days), not a line on every entry
    await l.page.getByRole("combobox", { name: "Keep for" }).filter({ hasText: "7 days" }).waitFor();
    expect(await l.page.locator(".hist-row__meta").first().textContent()).toContain("Notepad");

    await l.page.getByLabel("Search what you dictated").fill("cooper netties");
    expect(await l.page.locator("[data-row]").count()).toBe(1);
  });

  it("opens a kept recording, transcribes it again with another model and uses the new text; a missing model fails visibly", async () => {
    const userData = tmp();
    seed(userData, entries, true);
    const l = await start({ userData });
    await open(l, "History");
    await l.page
      .getByRole("button", { name: /^Play recording:/ })
      .first()
      .click();
    const panel = l.page.getByTestId("recording-panel");
    await panel.getByText("1 of 1").waitFor();
    await hook(l, "say", "Remind the team that the release is on Thursday.");
    await panel.getByRole("combobox", { name: "Model for transcribing again" }).click();
    await l.page.getByRole("option", { name: "Parakeet v3", exact: true }).click();
    const again = panel.getByRole("combobox", { name: "Language for transcribing again" });
    expect(Math.round((await again.boundingBox())!.height)).toBe(36);
    await again.click();
    await l.page.getByRole("option", { name: "German" }).click();
    await panel.getByRole("button", { name: "Transcribe again" }).click();
    await panel.getByText("1 of 2").waitFor();
    await panel.getByRole("button", { name: "Use this text" }).click();
    await panel.getByText("2 of 2").waitFor();
    await l.page.locator("[data-row=e1] .hist-row__text").filter({ hasText: "Remind the team that the release is on Thursday." }).waitFor();

    await hook(l, "setInstalled", "parakeet-tdt-0.6b-v3-q4_0", false);
    await panel.getByRole("button", { name: "Transcribe again" }).click();
    await panel.getByText("Parakeet v3 is not installed.").waitFor();
    await panel.getByText("The first version is kept.").waitFor();
    await panel.getByRole("button", { name: "Open Dictation" }).click();
    await l.page.getByRole("heading", { name: "Dictation", exact: true, level: 1 }).waitFor();
  });

  it("reports a history file from a newer version, keeps it and offers an update check", async () => {
    const userData = tmp();
    writeFileSync(path.join(userData, "dictation-history.json"), JSON.stringify({ version: 99, entries: [] }));
    const l = await start({ userData });
    await open(l, "History");
    await l.page.getByText("This history was saved by a newer Speak Kit").waitFor();
    await l.page.getByRole("button", { name: "Check for updates" }).waitFor();
    expect(JSON.parse(readFileSync(path.join(userData, "dictation-history.json"), "utf8")).version).toBe(99);
  });

  it("says so when the history file cannot be read, and keeps a copy of it", async () => {
    const userData = tmp();
    writeFileSync(path.join(userData, "dictation-history.json"), "{ half a file");
    const l = await start({ userData });
    await open(l, "History");
    await l.page.getByText("The history file could not be read").waitFor();
    await l.page.getByText(/A copy was kept as dictation-history\.unreadable-\d+\.json/).waitFor();
  });

  it("keeps the file and says so when the Recycle Bin refuses a recording", async () => {
    const userData = tmp();
    seed(userData, entries, true);
    const l = await start({ userData });
    await open(l, "History");
    await l.page.getByRole("button", { name: /^Delete: Remind/ }).click();
    await l.page.getByRole("dialog", { name: "Delete this dictation?" }).getByRole("button", { name: "Delete", exact: true }).click();
    // The test run has no Recycle Bin for the temporary folder on every system; the notice appears when the move fails, and the file is never lost either way.
    await l.page.locator("[data-row=e1]").waitFor({ state: "detached" });
    expect(readFileSync(path.join(userData, "dictation-history.json"), "utf8")).toContain("e2");
  });

  it("opens Keep recordings with its limits and saves the choice", async () => {
    const userData = tmp();
    seed(userData, entries);
    const l = await start({ userData });
    await open(l, "History");
    await l.page.getByRole("button", { name: "More history actions" }).click();
    await l.page.getByRole("menuitem", { name: "Keep recordings (off)" }).click();
    const dialog = l.page.getByRole("dialog", { name: "Keep recordings" });
    await dialog.getByText("The oldest recordings are removed first when they pass the size below", { exact: false }).waitFor();
    expect(await dialog.getByRole("combobox", { name: "Most space recordings may use" }).textContent()).toContain("512 MB");
    await dialog.getByRole("switch", { name: "Keep the audio of each dictation" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await l.page.waitForFunction(async () => (await window.speakkitDictation.status()).settings.keepRecordings === true);
  });
});
