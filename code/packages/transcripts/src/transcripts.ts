import { RATE } from "./chunker";
import { createJob } from "./jobs";
import type { Outcome, Row, Transcripts, TranscriptsDeps } from "./api";
import { toRow } from "./row";
import { DiskFullError } from "./fs";
import { failures, MAX_HOURS } from "./formats";
import { createMeetingShelf } from "./meeting-shelf";
import { createGates, JobQueue, QueueFullError } from "./queue";
import { sweep, audioTotal } from "./retention";
import { SearchIndex } from "./search";
import { viewOf } from "./notes";
import { notesRunner } from "./notes-pass";
import { openStore, type Store } from "./store";
import { provisionalTitle } from "./title";
import type { Entry, Failure, Speaker } from "./types";
import { encodeWav16k } from "./wav";
import { openPcm } from "./wav-stream";

export type { Detail, Outcome, Row, Transcripts, TranscriptsDeps } from "./api";

export async function createTranscripts(d: TranscriptsDeps): Promise<Transcripts> {
  const store: Store = await openStore({ dir: d.dir, fs: d.fs, now: d.now, newId: d.newId });
  const index = new SearchIndex();
  const queue = new JobQueue();
  const { clear, preempt } = createGates({ busy: d.busy, sleep: d.sleep });
  const writing = new Set<string>();
  let notesIdle: Promise<unknown> = Promise.resolve();
  let idle: Promise<unknown> = Promise.resolve();

  const indexOne = async (e: Entry) => {
    await shelf.load(e);
    if (e.status !== "done" && e.status !== "interrupted" && e.status !== "cancelled") return index.remove(e.id);
    index.set(e.id, `${e.title}\n${(await store.segments(e.id)).map((s) => s.text).join(" ")}`);
  };
  /** Saves a change; when the disk refuses it the change still shows in the window (and the last saved state is what the next start finds). */
  const settle = async (id: string, patch: Parameters<Store["update"]>[1]): Promise<Entry | undefined> => {
    try {
      return await store.update(id, patch);
    } catch {
      store.patchMemory(id, patch);
      return store.get(id);
    }
  };
  const failure = (e: unknown): Failure => (e instanceof DiskFullError ? failures.diskFull() : failures.failed());
  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } finally {
      d.changed();
    }
  };

  const shelf = createMeetingShelf({ store, queue, run });
  const row = (e: Entry, snippet?: string): Row => toRow(e, { queue, writing, now: d.now(), snippet });

  const quit = new AbortController();
  const notesPass = notesRunner({ d, quit: quit.signal, reindex: indexOne, store, settle, writing, failure });

  const job = createJob({
    d,
    store,
    clear,
    preempt,
    settle,
    indexOne,
    failure,
    afterFile: (id) => {
      if (d.notes?.()) notesIdle = Promise.all([notesIdle, notesPass(id)]);
    },
  });

  const enqueue = (id: string): Outcome<{ position: number }> => {
    try {
      const position = queue.add(id, (signal) => {
        const p = job(id, signal);
        idle = p;
        return p;
      });
      return { ok: true, position };
    } catch (err) {
      return { ok: false, failure: err instanceof QueueFullError ? { code: "failed", message: "Too many transcripts are waiting. Try again when some are done." } : failure(err) };
    }
  };

  /** Deletes a transcript for good. Its audio goes to the recycle bin first; audio that cannot be recycled is deleted with the transcript. */
  async function purge(id: string) {
    for (const audio of store.audioPaths(id)) {
      if (d.recycle && (await d.fs.exists(audio).catch(() => false)))
        await d.recycle(audio).catch(() => {
          // an audio file that cannot be recycled stays until the next cleanup
        });
    }
    await store.remove(id);
  }

  /** Stops the work on a transcript, then deletes it. */
  async function removeOne(id: string) {
    // Only its own work has to end first: one that waits must not wait for the one that runs.
    const runs = queue.running === id;
    if (queue.cancel(id, "cancel") && runs) await idle;
    index.remove(id);
    shelf.forget(id);
    await purge(id);
  }

  async function sweepNow() {
    // A list that cannot be changed: deleting files would leave rows without their audio.
    if (store.newer || store.unreadable) return { removed: 0, audioDropped: 0 };
    const s = sweep(store.list(), d.now());
    for (const id of s.remove) {
      index.remove(id);
      await purge(id);
    }
    for (const id of s.dropAudio) await store.dropAudio(id);
    return { removed: s.remove.length, audioDropped: s.dropAudio.length };
  }

  const ready = (async () => {
    await run(() => sweepNow());
    for (const e of store.list()) await indexOne(e);
    // A meeting cut short by a quit or a crash goes on by itself.
    for (const e of store.list().reverse()) {
      if (e.kind !== "meeting" || e.status !== "interrupted" || e.audioBytes === 0 || store.newer) continue;
      await settle(e.id, { status: "queued" });
      if (!enqueue(e.id).ok) await settle(e.id, { status: "interrupted" });
    }
  })();

  return {
    ready,
    notice: () => ({ newer: store.newer, ...(store.unreadable && { unreadable: true }), ...(store.recoveredFrom && { recoveredFrom: store.recoveredFrom }) }),
    list({ search }: { search?: string } = {}) {
      const q = search?.trim();
      if (q) {
        const out: Row[] = [];
        for (const h of index.search(q)) {
          const e = store.get(h.id);
          if (e) out.push(row(e, h.snippet));
        }
        return out;
      }
      return store.list().map((e) => row(e));
    },
    async get(id) {
      const e = store.get(id);
      if (!e) return undefined;
      const notes = viewOf(await store.notes(id), writing.has(id));
      const typedNotes = e.kind === "meeting" ? await store.typedNotes(id).catch(() => undefined) : undefined;
      return { ...row(e), segments: await store.segments(id), ...(notes && { notes }), ...(typedNotes && { typedNotes }) };
    },
    ...shelf.api,
    importAudio: ({ name, pcm, language }) =>
      run(async () => {
        if (pcm.length / RATE > MAX_HOURS * 3600) return { ok: false, failure: failures.tooLong() };
        if (!pcm.length) return { ok: false, failure: failures.decode(name) };
        const id = store.newId();
        const wav = encodeWav16k(pcm);
        try {
          await store.writeAudio(id, wav);
          await store.add({
            id,
            title: provisionalTitle({ name, at: d.now() }),
            sourceName: name,
            language,
            model: d.model(),
            durationSec: pcm.length / RATE,
            audioBytes: wav.byteLength,
          });
        } catch (err) {
          await d.fs.remove(store.audioPath(id)).catch(() => {});
          return { ok: false, failure: failure(err) };
        }
        const q = enqueue(id);
        if (!q.ok) {
          await store.remove(id).catch(() => {});
          return q;
        }
        return { ok: true, id };
      }),
    importMeeting: ({ key, title, language, tracks, startedAt, typedNotes }) =>
      run(async () => {
        const id = key ? `meeting-${key}` : store.newId();
        const given = (["you", "others"] as Speaker[]).flatMap((t) => (tracks[t] ? [{ t, from: tracks[t] }] : []));
        const dropSources = async () => {
          for (const g of given) await d.fs.remove(g.from).catch(() => {});
        };
        // With a list that cannot be read, a row for this meeting may exist unseen: nothing is touched.
        if (store.unreadable || store.newer) return { ok: false, failure: failures.failed() };
        // An earlier try got as far as the row and was cut off before it cleaned up.
        if (store.get(id)) {
          if (typedNotes) await shelf.adopt(id, typedNotes);
          await dropSources();
          return { ok: true, id };
        }
        // The recording is the only copy until the row is saved: the library takes a second name for each track, so a kill at any step can be tried again.
        try {
          let samples = 0;
          let bytes = 0;
          for (const g of given) {
            samples = Math.max(samples, (await openPcm(d.fs, g.from)).length);
            bytes += (await d.fs.size(g.from)) ?? 0;
          }
          if (!samples) return { ok: false, failure: failures.decode(title) };
          for (const g of given) await d.fs.copy(g.from, store.audioPath(id, g.t));
          if (typedNotes) await store.saveTypedNotes(id, typedNotes, true);
          await store.add({ id, kind: "meeting", tracks: given.map((g) => g.t), title, language, model: d.model(), durationSec: samples / RATE, audioBytes: bytes, ...(startedAt && { startedAt }) });
          shelf.typed(id, typedNotes ?? "");
        } catch (err) {
          if (typedNotes) await store.dropTypedNotes(id).catch(() => {});
          // Only a copy whose source is still there goes away.
          for (const g of given) if (await d.fs.exists(g.from)) await d.fs.remove(store.audioPath(id, g.t)).catch(() => {});
          return { ok: false, failure: failure(err) };
        }
        await dropSources();
        // A full queue leaves the meeting in the list, to be resumed.
        const q = enqueue(id);
        if (!q.ok) await settle(id, { status: "failed", failure: q.failure });
        return { ok: true, id };
      }),
    editSegment: (id, index, text) =>
      run(async () => {
        const e = store.get(id);
        const said = text.trim();
        if (!e || e.status !== "done" || !said) return false;
        const segments = await store.segments(id);
        if (!segments[index]) return false;
        segments[index] = { ...segments[index], text: said };
        await store.saveSegments(id, segments);
        await indexOne(e);
        return true;
      }),
    audioFiles: async (id) => {
      if (!store.get(id)?.audioBytes) return [];
      const found: string[] = [];
      for (const f of store.audioPaths(id)) if (await d.fs.exists(f)) found.push(f);
      return found;
    },
    keepAudio: (id, keep) =>
      run(async () => {
        if (store.get(id)?.audio !== "ask") return;
        if (keep) await store.update(id, { audio: "keep" });
        else await store.dropAudio(id);
      }),
    resume: (id) =>
      run(async () => {
        const e = store.get(id);
        if (!e || queue.has(id) || !(e.status === "interrupted" || e.status === "failed" || e.status === "cancelled")) return { ok: false, failure: failures.failed() };
        await settle(id, { status: "queued", failure: undefined });
        const q = enqueue(id);
        if (!q.ok) {
          await settle(id, { status: "failed", failure: q.failure });
          return q;
        }
        return { ok: true };
      }),
    cancel: (id) =>
      run(async () => {
        const wasWaiting = queue.waiting.includes(id);
        if (queue.cancel(id, "cancel") && wasWaiting) await settle(id, { status: "cancelled" });
      }),
    writeNotes: (id) => run(() => notesPass(id)),
    rename: (id, title) =>
      run(async () => {
        const t = title.trim();
        if (!t) return;
        const e = await store.update(id, { title: t.slice(0, 200) });
        await indexOne(e);
      }),
    remove: (id) => run(() => removeOne(id)),
    removeAllFiles: () =>
      run(async () => {
        const files = store.list().filter((e) => e.kind !== "meeting");
        for (const e of files) await removeOne(e.id);
        return files.length;
      }),
    dropAudio: (id) =>
      run(async () => {
        const e = store.get(id);
        if (!e || e.status === "transcribing" || e.status === "queued" || (e.kind === "meeting" && e.status !== "done")) return;
        await store.dropAudio(id);
      }),
    dropAllAudio: () =>
      run(async () => {
        let n = 0;
        for (const e of store.list()) {
          if (e.kind === "meeting" || e.audioBytes === 0 || e.status === "transcribing" || e.status === "queued") continue;
          await store.dropAudio(e.id);
          n++;
        }
        return n;
      }),
    sweep: () => run(sweepNow),
    storage: () => {
      const size = (all: Entry[]) => ({ audioBytes: audioTotal(all), count: all.length });
      const meeting = (e: Entry) => e.kind === "meeting";
      return { ...size(store.list().filter((e) => !meeting(e))), meetings: size(store.list().filter(meeting)) };
    },
    async dispose() {
      queue.stopAll("quit");
      quit.abort();
      await idle;
      await notesIdle;
    },
  };
}
