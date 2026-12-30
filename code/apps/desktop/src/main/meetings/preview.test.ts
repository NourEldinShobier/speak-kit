import { describe, expect, it } from "vite-plus/test";
import type { MeetingPreview, MeetingTrack } from "../../shared/meetings/contract";
import type { CaptureSource } from "./capture";
import { fileName, mix } from "./files";
import { createPreview } from "./preview";

function setup(refuse?: "mic-denied" | "system-audio") {
  const opened: (MeetingTrack | undefined)[] = [];
  let live = 0;
  const sent: MeetingPreview[] = [];
  const source = (): CaptureSource => {
    let on = false;
    return {
      async open(h, only) {
        opened.push(only);
        if (!only && refuse) return { ok: false, reason: refuse };
        on = true;
        live++;
        h.block(0, new Float32Array([0.5]), new Float32Array([0]));
        return { ok: true, devices: { you: "Headset" } };
      },
      close: async () => {
        if (on) live--;
        on = false;
      },
    };
  };
  const preview = createPreview({ source, send: (p) => sent.push(p), freeBytes: async () => 10 * 1024 ** 3 });
  return { preview, opened, sent, live: () => live };
}

describe("meeting preview", () => {
  it("measures both sides and releases the devices when closed", async () => {
    const s = setup();
    await s.preview.set(true);
    expect(s.sent.at(-1)).toMatchObject({ levels: { you: 0.5, others: 0 }, devices: { you: "Headset" }, mic: "ok", system: true, lowSpace: false });
    await s.preview.set(false);
    expect(s.live()).toBe(0);
  });

  it.each([
    ["mic-denied", "others", { mic: "denied", system: true }],
    ["system-audio", "you", { mic: "ok", system: false }],
  ] as const)("falls back to one side after %s", async (refuse, only, view) => {
    const s = setup(refuse);
    await s.preview.set(true);
    expect(s.opened).toEqual([undefined, only]);
    expect(s.sent.at(-1)).toMatchObject(view);
  });

  it("opens nothing when closed before it could", async () => {
    const s = setup();
    void s.preview.set(true);
    await s.preview.set(false);
    expect(s.live()).toBe(0);
  });
});

describe("meeting files", () => {
  it("mixes with clipping and makes a safe file name", () => {
    expect([...mix([new Int16Array([30000, 1]), new Int16Array([30000])])]).toEqual([32767, 1]);
    expect(fileName('a/b:"c"', "txt")).toBe("a b c.txt");
    expect(fileName("///", "md")).toBe("meeting.md");
  });
});
