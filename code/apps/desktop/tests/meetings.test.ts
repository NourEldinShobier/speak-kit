import { afterEach, describe, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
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

  it("recovers a recording after the app was killed", async () => {
    const userData = tmp();
    const first = await start(userData);
    expect(await begin(first)).toBe("recording");
    await expect.poll(() => recorded(userData), { timeout: 20_000 }).toBeGreaterThan(40 * 32_000);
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
  });
});
