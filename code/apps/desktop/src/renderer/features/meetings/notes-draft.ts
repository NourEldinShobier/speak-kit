import type { MeetingsBridge } from "../../../shared/meetings/contract";
import { meetings } from "./api";

/** How long typing must rest before a save, and the longest a character waits while somebody keeps typing. */
const REST_MS = 500;
const MOST_MS = 3000;
const RETRY_MS = 2000;
/** Tries after the page has let go of notes that cannot be saved (the meeting may be deleted by then). */
const LAST_TRIES = 30;

/** "empty": nothing was typed yet, so there is nothing to say about saving. */
export type NotesStatus = "empty" | "saving" | "saved" | "failed";
type Store = Pick<MeetingsBridge, "typedNotes" | "saveTypedNotes">;

/**
 * The notes of one recording. The text field keeps its own value and only reports it here, so neither a save nor a failure touches the field.
 * A draft outlives the page: leaving the page saves at once, a failed save is tried again, and coming back shows what was typed.
 */
export class NotesDraft {
  text = "";
  status: NotesStatus = "empty";
  #typed = 0;
  #sent = 0;
  #saved = 0;
  #loaded = false;
  #dropped = false;
  #tries = Infinity;
  #due = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #listeners = new Set<() => void>();
  readonly #id: string;
  readonly #store: Store;
  readonly #onLoaded = new Set<(before: string) => void>();

  constructor(id: string, store: Store) {
    this.#id = id;
    this.#store = store;
    void this.#load();
  }

  readonly subscribe = (l: () => void): (() => void) => {
    this.#listeners.add(l);
    return () => void this.#listeners.delete(l);
  };

  /** `cb` gets the text that was stored and now stands before what was typed meanwhile. */
  onLoaded(cb: (before: string) => void): () => void {
    this.#onLoaded.add(cb);
    return () => void this.#onLoaded.delete(cb);
  }

  /** Everything typed is on disk, or there is no longer a place for it. */
  get settled(): boolean {
    return this.#dropped || this.#saved === this.#typed;
  }

  type(text: string): void {
    this.text = text;
    this.#typed++;
    if (this.#dropped) return;
    if (this.status !== "failed") this.#set("saving");
    const now = Date.now();
    this.#due ||= now + MOST_MS;
    this.#later(Math.min(REST_MS, Math.max(0, this.#due - now)));
  }

  /** Saves now what is not on its way yet. The call to main goes out before this returns, so a Stop right after it comes second. */
  flush(): void {
    if (this.#sent !== this.#typed) this.#save();
  }

  /** The page is gone: save, and stop trying at some point. */
  release(): void {
    this.#tries = LAST_TRIES;
    this.flush();
  }

  /** The page is there again. */
  hold(): void {
    this.#tries = Infinity;
    if (this.#loaded && this.status === "failed") this.#later(0);
  }

  /** The recording is deleted, and the notes with it. */
  drop(): void {
    this.#dropped = true;
    clearTimeout(this.#timer);
    this.#emit();
  }

  async #load(): Promise<void> {
    let before: string;
    try {
      before = await this.#store.typedNotes(this.#id);
    } catch {
      // Not knowing what is stored, a save could overwrite it: nothing is saved until this has worked.
      if (this.#typed) this.#set("failed");
      if (!this.#dropped && this.#tries-- > 0) setTimeout(() => void this.#load(), RETRY_MS);
      return;
    }
    if (this.#dropped) return;
    this.#loaded = true;
    if (before) {
      const front = this.text ? `${before}\n` : before;
      this.text = front + this.text;
      for (const cb of this.#onLoaded) cb(front);
      if (!this.#typed) this.#set("saved");
    }
    if (this.#typed) this.#save();
  }

  #later(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#save(), ms);
  }

  #save(): void {
    clearTimeout(this.#timer);
    if (this.#dropped || !this.#loaded) return;
    this.#due = 0;
    const version = this.#typed;
    this.#sent = version;
    this.#store.saveTypedNotes(this.#id, this.text).then(
      (ok) => this.#answered(version, ok),
      () => this.#answered(version, false),
    );
  }

  #answered(version: number, ok: boolean): void {
    if (this.#dropped) return;
    if (ok) {
      this.#saved = Math.max(this.#saved, version);
      return this.#set(this.settled ? "saved" : "saving");
    }
    // A newer save is on its way or already there: only its answer counts.
    if (version < this.#sent || this.#saved >= version) return;
    this.#set("failed");
    if (this.#tries-- > 0) this.#later(RETRY_MS);
  }

  #set(status: NotesStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.#emit();
  }

  #emit(): void {
    for (const l of this.#listeners) l();
  }
}

/** Drafts that are open, or whose last save is still under way. */
const drafts = new Map<string, NotesDraft>();

/** `id` is the recording's id or its library id ("meeting-" in front): both give the same draft, so the meeting page goes on with what the recording page could not save yet. */
export function notesDraft(id: string): NotesDraft {
  const meetingId = id.replace(/^meeting-/, "");
  let d = drafts.get(meetingId);
  if (!d) {
    for (const [other, old] of drafts) if (old.settled) drafts.delete(other);
    d = new NotesDraft(meetingId, { typedNotes: (id) => meetings().typedNotes(id), saveTypedNotes: (id, text) => meetings().saveTypedNotes(id, text) });
    drafts.set(meetingId, d);
  }
  return d;
}

/** Before Stop or Quit from anywhere. */
export const flushNotes = (): void => drafts.forEach((d) => d.flush());

/** Saves everything typed and resolves once it is on disk. A save that fails is tried again, so the caller sets the limit. */
export async function notesSaved(): Promise<void> {
  flushNotes();
  await Promise.all(
    [...drafts.values()].map(
      (d) =>
        new Promise<void>((done) => {
          const check = () => {
            if (!d.settled) return;
            off();
            done();
          };
          const off = d.subscribe(check);
          check();
        }),
    ),
  );
}
