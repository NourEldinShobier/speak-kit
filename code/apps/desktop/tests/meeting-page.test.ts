import { afterEach, expect, it } from "vite-plus/test";
import { mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MeetingsBridge } from "../src/shared/meetings/contract";
import { launch, removeDir, type Launched } from "./harness";

type W = { speakkitMeetings: MeetingsBridge };

let l: Launched | undefined;
let userData = "";
afterEach(async () => {
  await l?.cleanup();
  if (userData) await removeDir(userData);
});

const LINES = 3000;
/** For looking at the page by hand: the folder gets pictures of it. */
const shots = process.env["MEETING_PAGE_SHOTS"];

/** The library's file with the words of one meeting. */
const wordsFile = (dir: string, id: string) => {
  const name = readdirSync(dir, { recursive: true, encoding: "utf8" }).find((f) => path.basename(f) === `${id}.json`);
  if (!name) throw new Error(`no words of ${id}`);
  return path.join(dir, name);
};
const recorded = () => {
  try {
    const dir = path.join(userData, "meetings");
    return statSync(path.join(dir, readdirSync(dir)[0]!, "you.pcm")).size;
  } catch {
    return 0;
  }
};

it("the page of a meeting: notes, names, playing from a line, and three hours of lines", async () => {
  userData = mkdtempSync(path.join(tmpdir(), "speakkit-meeting-page-"));
  l = await launch({ userData, config: { setupDone: true, setupSkipped: false }, env: { SPEAKKIT_TEST: "1", SPEAKKIT_FAKE_MEETING: "1" } });
  const p = l.page;
  const shot = async (name: string) => void (shots && (await p.screenshot({ path: path.join(shots, `${name}.png`) })));
  await p.evaluate(() => (window as unknown as W).speakkitMeetings.start({ title: "Planning call" }));
  await expect.poll(recorded, { timeout: 30_000 }).toBeGreaterThan(40 * 32_000);
  await p.evaluate(() => (window as unknown as W).speakkitMeetings.stop());
  const first = () => p.evaluate(async () => (await (window as unknown as W).speakkitMeetings.list())[0]);
  await expect.poll(async () => (await first())?.state, { timeout: 30_000 }).toBe("ready");
  const { id } = (await first())!;
  await p.evaluate((of) => (window as unknown as W).speakkitMeetings.keepAudio(of, true), id);

  // As many lines as three hours of talk have. The audio stays short: only the first lines are played.
  const segments = Array.from({ length: LINES }, (_, i) => ({
    start: i * 3.6,
    end: i * 3.6 + 3,
    speaker: i % 2 ? "you" : "others",
    text:
      i % 5
        ? `Line number ${i}.`
        : `Line number ${i}, and it is a long one: the printer needs the final files by the fifth, though, because after that we lose our place and have to wait for two more weeks.`,
  }));
  writeFileSync(wordsFile(userData, id), JSON.stringify({ segments }));

  await p.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Meetings", exact: true }).click();
  await p
    .getByTestId("meeting-row")
    .getByRole("button", { name: /Planning call/ })
    .first()
    .click();
  await p.getByRole("heading", { name: "Planning call" }).waitFor();
  const lines = p.locator(".mline");
  await expect.poll(() => lines.count()).toBe(LINES);

  // Notes: nothing is said before an edit, then they are saved.
  const notes = p.getByRole("textbox", { name: "Your notes" });
  expect(await p.locator(".mpage-notes header").innerText()).toBe("Your notes");
  await notes.fill("Files go to the printer on Monday.\nLast day is the fifth.");
  await p.locator(".mpage-notes").getByText("Saved", { exact: true }).waitFor();
  expect(await p.evaluate((of) => (window as unknown as W).speakkitMeetings.typedNotes(of), id)).toContain("Last day");

  // The title, in place.
  await p.getByRole("main").getByRole("button", { name: "Rename", exact: true }).click();
  await p.keyboard.type("Printer call");
  await p.keyboard.press("Enter");
  await p.getByRole("heading", { name: "Printer call" }).waitFor();

  // "Others" gets a name, in this meeting only.
  await p.getByRole("button", { name: "Rename “Others”" }).click();
  await p.getByRole("textbox", { name: "Name" }).fill("Interior design studio");
  await shot("name");
  await p.keyboard.press("Enter");
  await p.getByRole("button", { name: "Rename “Interior desi…”" }).waitFor();
  expect(await lines.first().locator(".mline__who").innerText()).toBe("Interior design studio");
  await shot("top");

  // A click on a time plays from there, and marks that line.
  const now = p.locator('.mline[aria-current="true"]');
  await lines.nth(1).locator(".mline__time").click();
  await p.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await expect.poll(() => now.textContent()).toContain("Line number 1.");

  // The person scrolls: the page stays there, with the Transcript line on top.
  const main = p.locator(".sk-main");
  const top = () => main.evaluate((el) => el.scrollTop);
  await main.hover();
  await p.mouse.wheel(0, 4000);
  await expect.poll(top).toBeGreaterThan(2000);
  await expect.poll(() => p.locator(".mpage-bar[data-stuck]").count()).toBe(1);
  await expect.poll(() => now.textContent(), { timeout: 10_000 }).toContain("Line number 2.");
  expect(await top()).toBeGreaterThan(2000);
  await shot("stuck");
  // The next Play goes back to the line and follows it again.
  await p.getByRole("button", { name: "Pause", exact: true }).click();
  await p.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => now.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(0);
  await expect.poll(top).toBeLessThan(2000);
  await shot("playing");

  // Space on a time pauses; the arrows go from line to line.
  await lines.nth(3).locator(".mline__time").focus();
  await p.keyboard.press("Space");
  await p.getByRole("button", { name: "Play", exact: true }).waitFor();
  await p.keyboard.press("ArrowDown");
  expect(await p.evaluate(() => document.activeElement?.closest(".mline")?.textContent)).toContain("Line number 4.");

  // Three hours scroll without long pauses, also while the page saves notes.
  const slow = await main.evaluate(async (el) => {
    const gaps: number[] = [];
    let last = performance.now();
    for (let i = 0; i < 120; i++) {
      el.scrollTop += 600;
      await new Promise((r) => requestAnimationFrame(r));
      gaps.push(performance.now() - last);
      last = performance.now();
    }
    gaps.sort((a, b) => a - b);
    return { middle: gaps[60]!, worst: gaps.at(-1)! };
  });
  if (shots) console.log("frame times, ms:", slow);
  // A CI machine draws in software and shares its processor: it only has to show that nothing hangs.
  expect(slow.middle).toBeLessThan(process.env.CI ? 200 : 50);

  if (shots) {
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.getTitle() && w.isResizable() && w.setSize(720, 760)));
    await main.evaluate((el) => (el.scrollTop = 0));
    await p.getByRole("main").getByRole("button", { name: "Rename", exact: true }).click();
    await p.keyboard.type("Planning call with the interior design studio");
    await p.keyboard.press("Enter");
    await p.getByRole("heading", { name: /interior design/ }).waitFor();
    await shot("narrow");
  }
}, 120_000);
