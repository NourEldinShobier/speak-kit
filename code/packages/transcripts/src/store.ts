import path from "node:path";
import type { Fs } from "./fs";
import type { NotesRecord } from "./notes";
import type { Entry, Segment, Speaker } from "./types";

/** 2 added `kind` on entries and `speaker` on segments. */
const VERSION = 2;

const TRACKS: readonly Speaker[] = ["you", "others"];

export class StoreError extends Error {
  readonly code: "newer-version" | "unreadable" | "not-found";
  constructor(code: "newer-version" | "unreadable" | "not-found", message: string) {
    super(message);
    this.code = code;
  }
}

export interface StoreOptions {
  dir: string;
  fs: Fs;
  newId(): string;
  now(): number;
}

export interface NewEntry extends Partial<Omit<Entry, "createdAt">> {
  title: string;
}

/** The text of a typed notes file; undefined when it is damaged. */
function notesIn(raw: Uint8Array): string | undefined {
  try {
    const { text } = JSON.parse(new TextDecoder().decode(raw)) as { text?: unknown };
    return typeof text === "string" ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The transcripts on disk:`manifest.json` (one row per transcript), `items/<id>.json` (the words) and `audio/<id>.wav`. Every write goes to a temporary file first
 * and is committed in memory only after it landed, so a failed write (disk full) leaves the store as it was. Writes run one at a time.
 */
export class Store {
  readonly #o: StoreOptions;
  #entries = new Map<string, Entry>();
  #chain: Promise<unknown> = Promise.resolve();
  /** The manifest was written by a newer version: it is read but never rewritten. */
  newer = false;
  /** Where an unreadable manifest was moved to; undefined when it was fine. */
  recoveredFrom: string | undefined;
  /** The manifest exists but could not be read (locked, no permission): nothing is written so it is not replaced. */
  unreadable = false;
  /** The manifest of an older version as it was read, until it has been copied aside. */
  #old: { version: number; raw: Uint8Array } | undefined;

  constructor(o: StoreOptions) {
    this.#o = o;
  }

  #p = (...parts: string[]) => path.join(this.#o.dir, ...parts);

  async open(): Promise<void> {
    let raw: Uint8Array | undefined;
    try {
      raw = await this.#o.fs.read(this.#p("manifest.json"));
    } catch {
      this.unreadable = true;
      return;
    }
    if (!raw) return;
    let parsed: { version?: unknown; entries?: unknown };
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw));
      if (!parsed || !Array.isArray(parsed.entries)) throw new Error("not a manifest");
    } catch {
      this.recoveredFrom = this.#p(`manifest.bad-${this.#o.now()}.json`);
      await this.#o.fs.rename(this.#p("manifest.json"), this.recoveredFrom);
      return;
    }
    this.newer = typeof parsed.version === "number" && parsed.version > VERSION;
    const from = typeof parsed.version === "number" ? parsed.version : 1;
    if (from < VERSION) this.#old = { version: from, raw };
    let changed = false;
    for (const e of parsed.entries as Entry[]) {
      if (!e || typeof e.id !== "string") continue;
      e.kind ??= "file";
      // Work that was running when the app stopped is not lost: it waits to be resumed. A recording from a version that had the recorder cannot be resumed.
      if (e.status === "transcribing" || e.status === "queued") {
        e.status = "interrupted";
        changed = true;
      } else if (String(e.status) === "recording") {
        e.status = "failed";
        e.failure = { code: "failed", message: "This recording was not finished and can no longer be transcribed." };
        changed = true;
      }
      this.#entries.set(e.id, e);
    }
    // A disk that refuses this write leaves the old file as it was; the next start tries again.
    if (changed && !this.newer) await this.#commit(new Map(this.#entries)).catch(() => {});
  }

  list(): Entry[] {
    return [...this.#entries.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): Entry | undefined {
    return this.#entries.get(id);
  }

  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(task, task);
    this.#chain = run.catch(() => {});
    return run;
  }

  async #commit(next: Map<string, Entry>): Promise<void> {
    if (this.unreadable) throw new StoreError("unreadable", "The list of transcripts could not be opened.");
    if (this.newer) throw new StoreError("newer-version", "This data was saved by a newer version of Speak Kit.");
    // The older list is copied aside before it is first replaced; if the copy fails, nothing is written.
    if (this.#old) {
      const backup = this.#p(`manifest.v${this.#old.version}.json`);
      if (!(await this.#o.fs.exists(backup))) await this.#o.fs.write(backup, this.#old.raw);
      this.#old = undefined;
    }
    await this.#o.fs.write(this.#p("manifest.json"), JSON.stringify({ version: VERSION, entries: [...next.values()] }));
    this.#entries = next;
  }

  #mutate(fn: (draft: Map<string, Entry>) => void): Promise<void> {
    return this.#serial(() => {
      const draft = new Map([...this.#entries].map(([k, e]) => [k, structuredClone(e)]));
      fn(draft);
      return this.#commit(draft);
    });
  }

  async add(n: NewEntry): Promise<Entry> {
    const entry: Entry = {
      kind: "file",
      durationSec: 0,
      language: "auto",
      model: "",
      status: "queued",
      chunksDone: 0,
      chunksTotal: 0,
      audioBytes: 0,
      ...n,
      id: n.id ?? this.#o.newId(),
      createdAt: this.#o.now(),
    };
    await this.#mutate((d) => void d.set(entry.id, entry));
    return structuredClone(entry);
  }

  /** A key set to `undefined` is removed from the entry. */
  async update(id: string, patch: { [K in keyof Omit<Entry, "id">]?: Entry[K] | undefined }): Promise<Entry> {
    if (!this.#entries.has(id)) throw new StoreError("not-found", "That transcript is gone.");
    await this.#mutate((d) => {
      const cur = d.get(id);
      if (!cur) return;
      const next: Record<string, unknown> = { ...cur, ...patch };
      for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
      d.set(id, next as unknown as Entry);
    });
    return structuredClone(this.#entries.get(id)!);
  }

  async saveSegments(id: string, segments: Segment[]): Promise<void> {
    await this.#serial(() => this.#o.fs.write(this.#p("items", `${id}.json`), JSON.stringify({ segments })));
  }

  async segments(id: string): Promise<Segment[]> {
    const raw = await this.#o.fs.read(this.#p("items", `${id}.json`));
    if (!raw) return [];
    try {
      const { segments } = JSON.parse(new TextDecoder().decode(raw)) as { segments?: Segment[] };
      return Array.isArray(segments) ? segments : [];
    } catch {
      return [];
    }
  }

  async saveNotes(id: string, rec: NotesRecord): Promise<void> {
    await this.#serial(() => this.#o.fs.write(this.#p("items", `${id}.notes.json`), JSON.stringify(rec)));
  }

  /** The saved notes; unreadable or missing notes are no notes (the words never depend on them). */
  async notes(id: string): Promise<NotesRecord | undefined> {
    const raw = await this.#o.fs.read(this.#p("items", `${id}.notes.json`)).catch(() => undefined);
    if (!raw) return undefined;
    try {
      const r = JSON.parse(new TextDecoder().decode(raw)) as NotesRecord;
      return r && typeof r === "object" ? r : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Saves what the person typed in a meeting, next to the words. False when the meeting is gone: a late save must not leave a file behind. `early`: the row is added after.
   */
  async saveTypedNotes(id: string, text: string, early = false): Promise<boolean> {
    return this.#serial(async () => {
      if (this.newer || this.unreadable || !(early || this.#entries.has(id))) return false;
      await this.#keepDamagedNotes(id);
      await this.#o.fs.write(this.#typedFile(id), JSON.stringify({ text }));
      return true;
    });
  }

  /** The typed notes; undefined when none were ever saved, or the file is damaged. Rejects when the file is there and cannot be read: that is not "no notes". */
  async typedNotes(id: string): Promise<string | undefined> {
    const raw = await this.#o.fs.read(this.#typedFile(id));
    return raw && notesIn(raw);
  }

  /** Meetings whose notes file was seen whole since the start: from then on only this store writes it. */
  readonly #notesChecked = new Set<string>();

  /** Before the first save over it, a damaged notes file is copied aside. A file that cannot be read stops the save. */
  async #keepDamagedNotes(id: string): Promise<void> {
    if (this.#notesChecked.has(id)) return;
    const raw = await this.#o.fs.read(this.#typedFile(id));
    if (raw?.length && notesIn(raw) === undefined) {
      let n = 1;
      while (await this.#o.fs.exists(this.#damagedFile(id, n))) n++;
      await this.#o.fs.write(this.#damagedFile(id, n), raw);
    }
    this.#notesChecked.add(id);
  }

  #damagedFile = (id: string, n: number) => this.#p("items", `${id}.typed.bad-${n}.json`);

  /** For an import that did not get as far as its row. */
  dropTypedNotes(id: string): Promise<void> {
    return this.#serial(() => this.#o.fs.remove(this.#typedFile(id)));
  }

  #typedFile = (id: string) => this.#p("items", `${id}.typed.json`);

  /** A file's audio, or one track of a meeting. */
  audioPath(id: string, track?: Speaker): string {
    return this.#p("audio", track ? `${id}.${track}.pcm` : `${id}.wav`);
  }

  /** Every audio file a transcript can have. */
  audioPaths(id: string): string[] {
    return [this.audioPath(id), ...TRACKS.map((t) => this.audioPath(id, t))];
  }

  newId(): string {
    return this.#o.newId();
  }

  /** Writes the audio file only; the entry may not exist yet (it is added after, so a full disk leaves nothing behind). */
  writeAudio(id: string, wav: Uint8Array): Promise<void> {
    return this.#serial(() => this.#o.fs.write(this.audioPath(id), wav));
  }

  async putAudio(id: string, wav: Uint8Array): Promise<void> {
    await this.writeAudio(id, wav);
    await this.update(id, { audioBytes: wav.byteLength });
  }

  /** Changes the entry in memory only, for a state that could not be written (a full disk). The last written state is what the next start sees. */
  patchMemory(id: string, patch: { [K in keyof Omit<Entry, "id">]?: Entry[K] | undefined }): void {
    const cur = this.#entries.get(id);
    if (!cur) return;
    const next: Record<string, unknown> = { ...cur, ...patch };
    for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
    this.#entries.set(id, next as unknown as Entry);
  }

  readAudio(id: string): Promise<Uint8Array | undefined> {
    return this.#o.fs.read(this.audioPath(id));
  }

  async dropAudio(id: string): Promise<void> {
    await this.#serial(async () => {
      for (const f of this.audioPaths(id)) await this.#o.fs.remove(f);
    });
    if (this.#entries.has(id)) await this.update(id, { audioBytes: 0, audioRemovedAt: this.#o.now(), audio: undefined, audioAskedAt: undefined });
  }

  /** Deletes the transcript, its words and its audio for good. The manifest row goes first: a crash in between leaves orphan files, never a row without data. */
  async remove(id: string): Promise<void> {
    if (!this.#entries.has(id)) return;
    await this.#mutate((d) => void d.delete(id));
    await this.#serial(async () => {
      await this.#o.fs.remove(this.#p("items", `${id}.json`));
      await this.#o.fs.remove(this.#p("items", `${id}.notes.json`));
      await this.#o.fs.remove(this.#typedFile(id));
      for (let n = 1; await this.#o.fs.exists(this.#damagedFile(id, n)); n++) await this.#o.fs.remove(this.#damagedFile(id, n));
      this.#notesChecked.delete(id);
      for (const f of this.audioPaths(id)) await this.#o.fs.remove(f);
      await this.#o.fs.remove(this.#p("audio", `${id}.raw`));
    });
  }
}

export const openStore = async (o: StoreOptions): Promise<Store> => {
  const s = new Store(o);
  await s.open();
  return s;
};
