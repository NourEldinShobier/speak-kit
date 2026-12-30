import type { HotkeySource as CoreHotkeys, KeyEvent } from "@speakkit/dictation";
import { cancelVk, CANCEL_KEY, hotkeyKeys, KEY_VK, keyOfVk, logiCid } from "../../shared/dictation/keys";
import type { ButtonLearn } from "../../shared/dictation/contract";
import { createButtons, type ButtonSource } from "./logitech/buttons";
import { type Chord, type HotkeyEvent, type HotkeySource as OsHotkeys } from "./types";

/** Every shortcut that reaches the key hook. An empty string is unset and registers nothing. The first three may be a learned mouse button ("logi:0x00c3") in place of keys. */
export interface HotkeyLayout {
  hotkey: string;
  pasteLast: string;
  learn: string;
  /** The second-language dictation shortcut: down and up, like the main one. */
  second: string;
  cancelKey: string;
}

export interface SwitchableHotkeys extends CoreHotkeys {
  /** Installs (true) or removes (false) the system-wide hook. While off, nothing is hooked and no key is touched. */
  enable(on: boolean): boolean;
  /** Takes the new shortcuts at once, also while the hook runs. */
  layout(l: HotkeyLayout): void;
  /** Swallow the cancel key while a toggled recording runs, and only then. */
  setCancelGrab(on: boolean): void;
  /** Keys pass through while paused. Resuming waits until no key is held, so a key held through the pause never counts as a press. */
  pause(on: boolean): void;
  readonly paused: boolean;
  readonly active: boolean;
  /** The Paste last chord was pressed. */
  onPasteLast(cb: () => void): void;
  /** The Learn correction chord was pressed. */
  onLearn(cb: () => void): void;
  /** Waits for a press on a Logitech mouse button, to use it as a shortcut. */
  learnButton(): Promise<ButtonLearn>;
  cancelLearnButton(): void;
  dispose(): void;
}

/** A hook that dies again within this time after a reinstall is not reinstalled again (a callback that always throws would loop). */
const REINSTALL_GAP_MS = 10_000;
const RESUME_POLL_MS = 50;

interface Deps {
  os: OsHotkeys;
  /** Logitech mouse buttons; the real source on Windows, none elsewhere. */
  buttons?: ButtonSource;
  now(): number;
  /** The hook died. `recovered` is true when it was reinstalled and runs again; false means the hotkey is dead until dictation is switched off and on. */
  onFault?(e: unknown, recovered: boolean): void;
  /** Schedules the wait before resuming; defaults to setTimeout. */
  after?(ms: number, fn: () => void): () => void;
  /** The paused state changed (resuming happens later than asked, once no key is held). */
  changed?(): void;
}

const EMPTY: HotkeyLayout = { hotkey: "", pasteLast: "", learn: "", second: "", cancelKey: CANCEL_KEY };
/** A mouse button is no key: its shortcut has no keys here, and the buttons source reports it. */
const chordOf = (hotkey: string): Chord => ({ keys: logiCid(hotkey) === undefined ? hotkeyKeys(hotkey).map((k) => KEY_VK[k]!) : [] });
const defaultAfter = (ms: number, fn: () => void): (() => void) => {
  const t = setTimeout(fn, ms);
  t.unref?.();
  return () => clearTimeout(t);
};

/**
 * Turns the OS hook (a few chords, events on the event loop) into the key stream dictation's session reads. Each chord reads as one key named after
 * its whole shortcut string, so the session needs no notion of chords. The hook is only installed while enabled and not paused.
 */
class Hotkeys implements SwitchableHotkeys {
  readonly #d: Required<Pick<Deps, "os" | "now" | "after">> & Pick<Deps, "onFault" | "changed" | "buttons">;
  #handler: ((e: KeyEvent) => boolean) | undefined;
  #layout = EMPTY;
  #enabled = false;
  #grab = false;
  #paused = false;
  #lastFault = -Infinity;
  #pasteLast: (() => void) | undefined;
  #learn: (() => void) | undefined;
  #waiting: (() => void) | undefined;
  #generation = 0;
  /** Shortcuts the session saw go down and not up yet. */
  readonly #held = new Set<string>();

  constructor(d: Deps) {
    this.#d = { ...d, after: d.after ?? defaultAfter };
    d.buttons?.onButton((cid, down) => this.#onButton(cid, down));
  }

  get paused(): boolean {
    return this.#paused;
  }
  get active(): boolean {
    return this.#d.os.active;
  }

  async subscribe(h: (e: KeyEvent) => boolean): Promise<() => void> {
    this.#handler = h;
    return () => {
      this.#handler = undefined;
      this.#d.os.stop();
    };
  }

  enable(on: boolean): boolean {
    this.#enabled = on;
    return this.#run() || !on;
  }

  layout(l: HotkeyLayout): void {
    this.#layout = l;
    if (this.#enabled && !this.#paused) this.#run();
  }

  setCancelGrab(on: boolean): void {
    if (this.#grab === on) return;
    this.#grab = on;
    if (this.#enabled && !this.#paused && this.#d.os.active) this.#d.os.grab(on ? [cancelVk(this.#layout.cancelKey)] : []);
  }

  onPasteLast(cb: () => void): void {
    this.#pasteLast = cb;
  }

  onLearn(cb: () => void): void {
    this.#learn = cb;
  }

  learnButton(): Promise<ButtonLearn> {
    return this.#d.buttons?.learn() ?? Promise.resolve({ ok: false, reason: "unavailable" });
  }

  cancelLearnButton(): void {
    this.#d.buttons?.cancelLearn();
  }

  pause(on: boolean): void {
    if (on) {
      this.#generation++;
      this.#waiting?.();
      this.#waiting = undefined;
      this.#paused = true;
      this.#d.os.stop();
      this.#syncButtons();
      // The release will never arrive through the removed hook: report it, so the session does not wait for a key that is up.
      for (const key of this.#held) this.#emit(key, false);
      this.#held.clear();
    } else if (this.#paused) this.#resume();
  }

  dispose(): void {
    this.#waiting?.();
    this.#d.os.stop();
    this.#d.buttons?.dispose();
  }

  #emit(key: string, down: boolean): void {
    this.#handler?.({ key, down, at: this.#d.now() });
  }

  #keyName(vk: number): string {
    return vk === cancelVk(this.#layout.cancelKey) ? this.#layout.cancelKey : keyOfVk(vk);
  }

  /** The session knows the hotkey by its shortcut string, a mouse button by its id. */
  #press(name: string, down: boolean): void {
    if (down) this.#held.add(name);
    else this.#held.delete(name);
    this.#emit(name, down);
  }

  /** A mouse button went down or up: it acts like the key it was given as, in whichever shortcut uses it. */
  #onButton(cid: number, down: boolean): void {
    const l = this.#layout;
    const hit = (hotkey: string) => hotkey !== "" && logiCid(hotkey) === cid;
    if (!this.#enabled || this.#paused || !this.#handler) return;
    if (hit(l.hotkey)) this.#press(l.hotkey, down);
    else if (hit(l.second)) this.#press(l.second, down);
    else if (down && hit(l.pasteLast)) this.#pasteLast?.();
    else if (down && hit(l.learn)) this.#learn?.();
  }

  /** Divert the buttons the shortcuts use, only while the shortcuts run. */
  #syncButtons(): void {
    const l = this.#layout;
    const live = this.#enabled && !this.#paused && this.#handler !== undefined;
    const cids = live ? [l.hotkey, l.pasteLast, l.learn, l.second].map(logiCid).filter((c) => c !== undefined) : [];
    this.#d.buttons?.assign(cids);
  }

  readonly #onEvent = (e: HotkeyEvent): void => {
    if (e.chord === "pasteLast" || e.chord === "learn") {
      if (e.kind === "down") (e.chord === "learn" ? this.#learn : this.#pasteLast)?.();
      return;
    }
    if (e.chord === "second") return this.#onSecond(e);
    if (e.kind === "down" || e.kind === "up") {
      if (e.chord === undefined && this.#layout.hotkey && logiCid(this.#layout.hotkey) === undefined) this.#press(this.#layout.hotkey, e.kind === "down");
    } else if (!e.chord) this.#emit(this.#keyName(e.vk), true);
  };

  #onSecond(e: HotkeyEvent): void {
    if ((e.kind === "down" || e.kind === "up") && this.#layout.second) this.#press(this.#layout.second, e.kind === "down");
    // Typing or clicking while it is down discards, as with the main key. A grabbed cancel key is the main tracker's to report.
    else if (e.kind === "other" && !(this.#grab && e.vk === cancelVk(this.#layout.cancelKey))) this.#emit(this.#keyName(e.vk), true);
  }

  readonly #onFault = (e: unknown): void => {
    const at = this.#d.now();
    const retry = this.#enabled && !this.#paused && at - this.#lastFault > REINSTALL_GAP_MS;
    this.#lastFault = at;
    this.#d.onFault?.(e, retry && this.#run());
  };

  #extras(): Record<string, Chord> {
    const l = this.#layout;
    const out: Record<string, Chord> = {};
    if (l.pasteLast) out.pasteLast = chordOf(l.pasteLast);
    if (l.learn) out.learn = chordOf(l.learn);
    if (l.second) out.second = chordOf(l.second);
    return out;
  }

  #run(): boolean {
    const { os } = this.#d;
    os.stop();
    this.#syncButtons();
    if (!this.#enabled || this.#paused || !this.#handler || !this.#layout.hotkey) return false;
    os.grab(this.#grab ? [cancelVk(this.#layout.cancelKey)] : []);
    os.setExtraChords?.(this.#extras());
    return os.start(chordOf(this.#layout.hotkey), { onEvent: this.#onEvent, onFault: this.#onFault }).ok;
  }

  /** Resumes once no key is held, so a key held through the pause never counts as a press. */
  #resume(): void {
    this.#waiting?.();
    const mine = ++this.#generation;
    const tryNow = () => {
      this.#waiting = undefined;
      if (!this.#paused || mine !== this.#generation) return;
      if (this.#d.os.anyKeyDown?.()) {
        this.#waiting = this.#d.after(RESUME_POLL_MS, tryNow);
        return;
      }
      this.#paused = false;
      if (this.#enabled) this.#run();
      this.#d.changed?.();
    };
    tryNow();
  }
}

export function createHotkeys(deps: Deps): SwitchableHotkeys {
  return new Hotkeys({ buttons: createButtons(), ...deps });
}
