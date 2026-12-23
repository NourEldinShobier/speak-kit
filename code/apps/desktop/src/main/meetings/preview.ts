import type { MeetingPreview, PerTrack } from "../../shared/meetings/contract";
import { MIN_START_BYTES, type CaptureSource } from "./capture";
import { rmsOf } from "./pcm";
import { logFailed } from "../log-failed";

export interface PreviewOptions {
  source: () => CaptureSource;
  send(p: MeetingPreview): void;
  freeBytes(): Promise<number>;
}

/** The side to try alone after both together were refused, if one can be left out. */
function oneSide({ system, mic }: MeetingPreview): "you" | "others" | undefined {
  if (!system) return "you";
  return mic === "ok" ? undefined : "others";
}

type Refusal = Extract<Awaited<ReturnType<CaptureSource["open"]>>, { ok: false }>["reason"];

/** Notes on the view which side was refused. */
function markRefused(view: MeetingPreview, reason: Refusal): void {
  if (reason === "mic-denied") view.mic = "denied";
  else if (reason === "mic-missing") view.mic = "missing";
  else view.system = false;
}

/** The start dialog's level check: the same source as a recording, but the samples are only measured, never written. */
export function createPreview({ source, send, freeBytes }: PreviewOptions) {
  let current: CaptureSource | undefined;
  /** Opening and closing run one after another, so a dialog closed early still releases the devices. */
  let queue: Promise<unknown> = Promise.resolve();
  let wanted = false;
  const levels: PerTrack<number> = { you: 0, others: 0 };

  async function release(): Promise<void> {
    const s = current;
    current = undefined;
    await s?.close().catch(logFailed("meeting.preview-close"));
  }

  async function open(): Promise<void> {
    await release();
    const view: MeetingPreview = { levels: { you: 0, others: 0 }, devices: {}, mic: "ok", system: true, lowSpace: (await freeBytes().catch(() => Infinity)) < MIN_START_BYTES };
    // Both sides first; a side that is refused is left out and the other is tried alone.
    for (const only of [undefined, "other" as const]) {
      if (!wanted) return;
      const want = only ? oneSide(view) : undefined;
      if (only && !want) break;
      const s = source();
      current = s;
      const r = await s.open(
        {
          block: (_, you, others) => {
            if (current !== s) return;
            levels.you = rmsOf(you);
            levels.others = rmsOf(others);
            send({ ...view, levels: { ...levels } });
          },
          track: () => {},
          died: () => void (current === s && release()),
        },
        want,
      );
      if (r.ok) {
        view.devices = r.devices ?? {};
        break;
      }
      await release();
      markRefused(view, r.reason);
    }
    if (wanted) send({ ...view, levels: { ...levels } });
  }

  return {
    set(on: boolean): Promise<void> {
      wanted = on;
      const next = queue.then(() => (on && wanted ? open() : release())).catch(logFailed("meeting.preview"));
      queue = next;
      return next;
    },
  };
}
