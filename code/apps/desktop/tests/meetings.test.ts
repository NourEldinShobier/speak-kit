import { afterEach, describe, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MeetingsBridge } from "../src/shared/meetings/contract";
import type { TranscriptsBridge } from "../src/shared/transcripts/contract";
import { launch, removeDir, type Launched } from "./harness";

type W = { speakkitMeetings: MeetingsBridge; speakkitTranscripts: TranscriptsBridge };

const running: Launched[] = [];
const dirs: string[] = [];
const start = async (userData: string) => {
  const l = await launch({ userData, config: { setupDone: true, setupSkipped: false }, env: { SPEAKKIT_TEST: "1", SPEAKKIT_FAKE_MEETING: "1" } });
  running.push(l);
  return l;
};
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "speakkit-meeting-"));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
  await Promise.all(dirs.splice(0).map(removeDir));
});

const begin = (l: Launched) => l.page.evaluate(async () => (await (window as unknown as W).speakkitMeetings.start({ title: "Test call" })).state);
/** The speakers of the first meeting transcript once it is done. */
const speakers = (l: Launched) =>
  l.page.evaluate(async () => {
    const t = (window as unknown as W).speakkitTranscripts;
    const row = (await t.list()).find((r) => r.kind === "meeting");
    if (row?.status !== "done") return row?.status ?? "none";
    return [...new Set((await t.get(row.id))!.segments.map((s) => s.speaker))].sort().join(",");
  });
/** Bytes of the recorded "you" track of the one meeting folder. */
const recorded = (userData: string) => {
  try {
    const dir = path.join(userData, "meetings");
    return statSync(path.join(dir, readdirSync(dir)[0]!, "you.pcm")).size;
  } catch {
    return 0;
  }
};

describe("meetings, with made-up sound", () => {
  it("records, stops, and makes a transcript with both speakers", async () => {
    const userData = tmp();
    const l = await start(userData);
    expect(await begin(l)).toBe("recording");
    await expect.poll(() => recorded(userData), { timeout: 20_000 }).toBeGreaterThan(40 * 32_000);
    expect(await l.page.evaluate(async () => (await (window as unknown as W).speakkitMeetings.stop()).state)).toBe("idle");
    await expect.poll(() => speakers(l), { timeout: 30_000 }).toBe("others,you");
    expect(readdirSync(path.join(userData, "meetings"))).toEqual([]);
  });

  it("has its own page: record from the first steps, stop, find it, and see it nowhere else", async () => {
    const l = await start(tmp());
    const p = l.page;
    const nav = (name: string) => p.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
    await nav("Meetings");
    await p.getByRole("heading", { name: "Record your first meeting" }).waitFor();
    expect(await p.getByRole("button", { name: "Record a meeting" }).count()).toBe(1);
    await p.getByRole("button", { name: "Record a meeting" }).click();
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByText("Tell the others you are recording.").waitFor();
    await p.getByLabel("Title").fill("Supplier");
    await p.getByRole("button", { name: "Start recording" }).click();
    const rec = p.getByTestId("meeting-recording");
    await rec.getByRole("heading", { name: "Supplier" }).waitFor();
    expect(await p.locator(".meet-chip").count()).toBe(0);
    await rec.getByRole("button", { name: "Rename" }).click();
    await p.keyboard.type("Supplier call");
    await p.keyboard.press("Enter");
    await rec.getByRole("heading", { name: "Supplier call" }).waitFor();

    const notes = rec.getByRole("textbox", { name: "Your notes" });
    await notes.click();
    await p.keyboard.type("price 4%", { delay: 30 });
    await rec.getByText("Saved", { exact: true }).waitFor();
    // From another page the chip leads back, and the notes are still there.
    await nav("Library");
    await p.getByRole("button", { name: /^Recording a meeting, .*Open$/ }).click();
    expect(await notes.inputValue()).toBe("price 4%");
    await expect.poll(() => notes.evaluate((el) => el === document.activeElement)).toBe(true);
    await rec.getByRole("button", { name: "Stop and delete" }).click();
    await p.getByText("The recording and your notes are deleted. This cannot be undone.").waitFor();
    await p.getByRole("button", { name: "Keep recording" }).click();
    await notes.click();
    await p.keyboard.press("End");

    await nav("Meetings");
    await p.getByRole("button", { name: /^Supplier call, Recording now/ }).waitFor();
    expect(await p.locator("[data-record-meeting]").count()).toBe(0);
    await p.getByRole("button", { name: "Back to recording" }).click();
    // Typed a moment before Stop: saved with the meeting.
    await notes.pressSequentially(", not 7%");
    await rec.getByRole("button", { name: "Stop", exact: true }).click();
    const stored = () =>
      p.evaluate(async () => {
        const m = (window as unknown as W).speakkitMeetings;
        const [row] = await m.list();
        return row ? m.typedNotes(row.id) : null;
      });
    await expect.poll(stored, { timeout: 20_000 }).toBe("price 4%, not 7%");
    // The recording page becomes the page of its meeting, and the list is one step back.
    // Its text is made at once here, so the question about the audio may stand over it.
    await p.getByRole("dialog", { name: "Keep the audio?" }).waitFor();
    await p.keyboard.press("Escape");
    await p.getByRole("main").getByRole("button", { name: "Meetings", exact: true }).click();
    await p.getByRole("heading", { name: "Today" }).waitFor();
    const row = p.getByTestId("meeting-row");
    expect(await row.count()).toBe(1);

    await p.keyboard.press("Control+k");
    await p.getByRole("combobox").fill("supplier");
    await p.getByRole("option", { name: /Supplier call/ }).waitFor();
    await p.keyboard.press("Escape");

    // Someone who had no meetings before this version never saw them elsewhere, so is told nothing.
    const moved = p.getByText("Meetings have their own page now.");
    await nav("Library");
    await p.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect(await p.evaluate(() => localStorage.getItem("meetings.movedSeen.library"))).toBe("1");
    expect(await moved.count()).toBe(0);
    // Someone who had this meeting before this version: none of the line's keys exist yet at the first start.
    await p.evaluate(() => {
      for (const key of ["meetings.movedChecked", "meetings.movedSeen.library", "meetings.movedSeen.history"]) localStorage.removeItem(key);
    });
    await p.reload();
    await nav("Library");
    await moved.waitFor();
    // The "text is ready" notice may name it; the Library itself does not.
    expect(await p.getByTestId("library").getByText("Supplier call").count()).toBe(0);
    await p.getByRole("note").getByRole("button", { name: "Open" }).click();
    await row.waitFor();
    await nav("Library");
    await p.getByRole("heading", { name: "Library", exact: true }).waitFor();
    expect(await p.getByText("Meetings have their own page now.").count()).toBe(0);

    await nav("Meetings");
    await p.getByRole("button", { name: "More options for Supplier call" }).click();
    await p.getByRole("menuitem", { name: /elete$/ }).click();
    await p.getByRole("dialog", { name: "Delete this meeting?" }).getByRole("button", { name: "Delete" }).click();
    await p.getByRole("heading", { name: "Record your first meeting" }).waitFor();
    await expect.poll(() => p.evaluate(() => document.activeElement?.hasAttribute("data-record-meeting"))).toBe(true);
  });

  it("finds a meeting by a word of its notes, names the others, exports it, and finds it again after a restart", async () => {
    const userData = tmp();
    const first = await start(userData);
    let p = first.page;
    const open = () => p.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Meetings", exact: true }).click();
    const search = () => p.getByLabel("Search titles, words and your notes");
    await first.page.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      await m.start({ title: "Weekly" });
      await m.stop();
    });
    await expect.poll(() => speakers(first), { timeout: 30_000 }).toBe("others,you");
    expect(await begin(first)).toBe("recording");
    await open();
    await p.getByRole("button", { name: "Back to recording" }).click();
    const rec = p.getByTestId("meeting-recording");
    await rec.getByRole("textbox", { name: "Your notes" }).click();
    await p.keyboard.type("Ask the bindery about Friday", { delay: 10 });
    await rec.getByRole("button", { name: "Stop", exact: true }).click();
    await p.getByRole("dialog", { name: "Keep the audio?" }).getByRole("button", { name: "Keep audio" }).click();
    await p.getByRole("main").getByRole("button", { name: "Meetings", exact: true }).click();

    const row = () => p.getByTestId("meeting-row");
    await expect.poll(() => row().count()).toBe(2);
    await search().fill("binder");
    await expect.poll(() => row().count()).toBe(1);
    await p.locator("mark", { hasText: "binder" }).waitFor();
    await row()
      .getByRole("button", { name: /Test call/ })
      .first()
      .click();
    await p.getByRole("heading", { name: "Test call" }).waitFor();
    expect(await p.getByRole("textbox", { name: "Your notes" }).inputValue()).toBe("Ask the bindery about Friday");

    await p.getByRole("button", { name: "Rename “Others”" }).click();
    await p.getByRole("textbox", { name: "Name" }).fill("Print shop");
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await p.getByRole("button", { name: "Rename “Print shop”" }).waitFor();

    const file = path.join(userData, "exported.txt");
    await first.app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    await p.getByRole("button", { name: "Export" }).click();
    await p.getByRole("menuitem", { name: /\.txt/ }).click();
    const exported = () => (existsSync(file) ? readFileSync(file, "utf8") : "");
    await expect.poll(exported).toContain("Print shop");
    expect(exported()).toMatch(/Your notes\s+Ask the bindery about Friday\s+Transcript/);

    running.splice(running.indexOf(first), 1);
    await first.cleanup();
    p = (await start(userData)).page;
    await open();
    await search().fill("bindery");
    await expect.poll(() => row().count()).toBe(1);
    await row()
      .getByRole("button", { name: /Test call/ })
      .first()
      .click();
    await p.getByRole("button", { name: "Rename “Print shop”" }).waitFor();
    expect(await p.getByRole("textbox", { name: "Your notes" }).inputValue()).toBe("Ask the bindery about Friday");
  });

  it("saves what was typed a moment before the app quits", async () => {
    const userData = tmp();
    const first = await start(userData);
    const p = first.page;
    await p.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      await m.start({ title: "Weekly" });
      await m.stop();
    });
    await expect.poll(() => speakers(first), { timeout: 30_000 }).toBe("others,you");
    // Answered, so the question about the audio does not stand over the page.
    await p.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      await m.keepAudio((await m.list())[0]!.id, true);
    });
    const notes = async (l: Launched) => {
      await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Meetings", exact: true }).click();
      await l.page
        .getByTestId("meeting-row")
        .getByRole("button", { name: /Weekly/ })
        .first()
        .click();
      return l.page.getByRole("textbox", { name: "Your notes" });
    };
    const field = await notes(first);
    await field.fill("the very last words");
    const gone = new Promise((r) => first.app.process().once("exit", r));
    await first.app.evaluate(({ app }) => app.quit()).catch(() => {});
    await gone;
    running.splice(running.indexOf(first), 1);
    const again = await notes(await start(userData));
    await expect.poll(() => again.inputValue()).toBe("the very last words");
  });

  it("asks over the whole window, from a row and from a search result", async () => {
    const userData = tmp();
    const old = path.join(userData, "meetings", "1700000000000-abcdef12");
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, "meeting.json"), JSON.stringify({ v: 1, title: "Cut off", startedAt: 1_700_000_000_000, state: "recording" }));
    for (const t of ["you", "others"]) writeFileSync(path.join(old, `${t}.pcm`), Buffer.alloc(32_000 * 60));
    const l = await start(userData);
    const p = l.page;
    for (const title of ["Weekly one", "Weekly two"])
      await p.evaluate(async (title) => {
        const m = (window as unknown as W).speakkitMeetings;
        await m.start({ title });
        await new Promise((r) => setTimeout(r, 500));
        await m.stop();
      }, title);
    await expect.poll(() => p.evaluate(async () => (await (window as unknown as W).speakkitMeetings.list()).filter((m) => m.state === "ready").length), { timeout: 30_000 }).toBe(2);
    await p.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Meetings", exact: true }).click();
    /** The backdrop is as large as the window, the dialog is in its middle, and a click on its text stays in it. */
    const covers = async (name: string) => {
      const dialog = p.getByRole("dialog", { name });
      await dialog.waitFor();
      const [scrim, box, win] = await p.evaluate(() => {
        const of = (s: string) => document.querySelector(s)!.getBoundingClientRect().toJSON() as DOMRect;
        return [of(".lm-scrim"), of(".lm-dialog"), { width: innerWidth, height: innerHeight }] as const;
      });
      expect([scrim.x, scrim.y, scrim.width, scrim.height], name).toEqual([0, 0, win.width, win.height]);
      expect(Math.abs(box.x + box.width / 2 - win.width / 2), name).toBeLessThan(2);
      await dialog.getByRole("heading", { name }).click();
      expect(await dialog.isVisible(), name).toBe(true);
      return dialog;
    };
    const fromMenu = async () => {
      for (const [item, name] of [
        ["Delete", "Delete this meeting?"],
        ["Rename", "Rename"],
        [/^Export/, "Export"],
        [/^Delete audio/, /^Delete audio/],
      ] as const) {
        await p.getByRole("button", { name: "More options for Weekly one" }).click();
        await p.getByRole("menuitem", typeof item === "string" ? { name: item, exact: true } : { name: item }).click();
        const title = typeof name === "string" ? name : (await p.locator(".lm-dialog__title").textContent())!;
        const dialog = await covers(title);
        if (item === "Rename") {
          await dialog.getByRole("textbox").click();
          await p.keyboard.press("End");
          await p.keyboard.press("ArrowDown");
          expect(await dialog.getByRole("textbox").evaluate((el) => el === document.activeElement)).toBe(true);
        }
        await p.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
      }
    };
    await fromMenu();
    await p.getByRole("button", { name: "Discard" }).click();
    await covers("Discard this recording?");
    // Beside the dialog: it closes, and the row under the mouse does not open.
    await p.mouse.click(700, 780);
    await p.getByRole("dialog").waitFor({ state: "detached" });
    await p.getByTestId("meetings").waitFor();
    await p.getByLabel("Search titles, words and your notes").fill("weekly");
    await expect.poll(() => p.getByTestId("meeting-row").count()).toBe(2);
    await fromMenu();
    await p.getByRole("button", { name: "Clear search" }).click();
    await p.getByRole("button", { name: "Discard" }).click();
    await p.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
    await expect.poll(() => existsSync(old)).toBe(false);
    await expect.poll(() => p.getByText("Cut off").count()).toBe(0);
  });

  it("recovers a recording after the app was killed", async () => {
    const userData = tmp();
    const first = await start(userData);
    expect(await begin(first)).toBe("recording");
    await expect.poll(() => recorded(userData), { timeout: 20_000 }).toBeGreaterThan(40 * 32_000);
    const typed = await first.page.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      const s = await m.state();
      return s.state === "recording" && (await m.saveTypedNotes(s.meetingId, "ask about delivery"));
    });
    expect(typed).toBe(true);
    const proc = first.app.process();
    running.splice(running.indexOf(first), 1);
    const gone = new Promise((r) => proc.once("exit", r));
    // taskkill answers with an error when one process of the tree ends before it gets there.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(proc.pid), "/t", "/f"], { stdio: "ignore" });
    else proc.kill("SIGKILL");
    await gone;

    const l = await start(userData);
    const id = await l.page.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      const [left] = await m.listUnfinished();
      const r = await m.recover(left!.id);
      return r.ok;
    });
    expect(id).toBe(true);
    await expect.poll(() => speakers(l), { timeout: 30_000 }).toBe("others,you");
    const found = await l.page.evaluate(async () => {
      const m = (window as unknown as W).speakkitMeetings;
      return { rows: await m.list(), hits: await m.search("deliver") };
    });
    expect(found.rows).toMatchObject([{ title: "Test call", state: "ready", preview: { from: "notes", text: "ask about delivery" }, askAudio: true }]);
    expect(found.hits).toMatchObject([{ lines: [{ source: "notes", marks: [{ from: 10, to: 17 }] }] }]);
  });
});
