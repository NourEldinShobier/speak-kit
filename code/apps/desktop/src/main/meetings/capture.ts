import { statfs } from "node:fs/promises";
import { begin, end, report, set, type Core } from "./capture-run";
import { CAP_SAMPLES, CAP_WARN_SAMPLES, type MeetingCapture, type MeetingCaptureOptions } from "./capture-types";
import { createMeetingStore } from "./store";

export { MIN_START_BYTES, type CaptureHandlers, type CaptureSource, type MeetingCapture, type MeetingPorts } from "./capture-types";

const freeOnDisk = async (dir: string) => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

const everyInterval = (ms: number, fn: () => void) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

export function createMeetingCapture({
  dir,
  ports,
  source,
  now = Date.now,
  freeBytes = freeOnDisk,
  every = everyInterval,
  cap = { samples: CAP_SAMPLES, warnSamples: CAP_WARN_SAMPLES },
}: MeetingCaptureOptions): MeetingCapture {
  const store = createMeetingStore(dir);
  const c: Core = { dir, ports, source, now, freeBytes, every, cap, store, listeners: new Set(), current: { state: "idle" } };
  return {
    state: () => c.current,
    subscribe(cb) {
      c.listeners.add(cb);
      return () => void c.listeners.delete(cb);
    },
    start({ title, only }) {
      if (c.current.state !== "idle" && c.current.state !== "failed") return c.starting ?? Promise.resolve(c.current);
      set(c, { state: "starting" });
      c.starting = begin(c, title, only).finally(() => (c.starting = undefined));
      return c.starting;
    },
    async stop() {
      await c.starting;
      return end(c, { endedBy: "user" });
    },
    ...meetingsOnDisk(c),
  };
}

/** The meetings in their folders: the one being recorded is left out, or goes through its writer. */
function meetingsOnDisk(c: Core): Omit<MeetingCapture, "state" | "subscribe" | "start" | "stop"> {
  const { store } = c;
  const running = (id: string) => id === c.run?.writer.id;
  return {
    get: store.get,
    listUnfinished: async () => (await store.listUnfinished()).filter((m) => !running(m.id)),
    listSaved: async () => (await store.listSaved()).filter((m) => !running(m.id)),
    recover: async (id) => (running(id) ? undefined : store.recover(id)),
    saveTypedNotes: store.saveTypedNotes,
    typedNotes: store.typedNotes,
    async rename(id, title) {
      const r = c.run;
      if (r?.writer.id !== id) return store.rename(id, title);
      await r.writer.rename(title);
      r.title = title;
      report(c, r);
      return true;
    },
    discard: async (id) => (running(id) ? "no" : store.remove(id)),
    clean: store.clean,
  };
}
