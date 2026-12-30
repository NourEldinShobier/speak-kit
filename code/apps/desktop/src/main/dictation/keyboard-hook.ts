import { createChordTracker, type ChordTracker } from "./chord-tracker";
import { EXTENDED, type Chord, type HotkeyEvent, type HotkeyHandlers, type HotkeySource, type HotkeyStart, type VirtualKey } from "./types";

export interface HookKey {
  vk: VirtualKey;
  /** KBDLLHOOKSTRUCT flags. */
  flags: number;
  /** dwExtraInfo of the event. */
  extra: number;
  down: boolean;
}

export interface InstalledHook {
  uninstall(): void;
}

/** A mouse button change as the low-level mouse hook reports it, already reduced to a virtual-key code (right 0x02, middle 0x04, X1 0x05, X2 0x06, left 0x01). Moves and the wheel never get here. The hook only watches clicks: they end a hold or a double-tap window. */
export interface HookClick {
  vk: VirtualKey;
  down: boolean;
  extra: number;
  flags: number;
}

/** The operating system side of the hotkey: one low-level hook and the real keyboard state. */
export interface HookBackend {
  /** `onKey` runs inside the hook callback and returns whether to swallow the key. Throws when the system refuses the hook. */
  install(onKey: (key: HookKey) => boolean, onFault: (error: unknown) => void): InstalledHook;
  keyIsDown(vk: VirtualKey): boolean;
  /** Presses and releases a key no program uses, tagged as this app's own input. */
  injectMask?(): void;
  /** The mouse hook; absent where the platform has none. */
  /** Identity of the window in front; when it changes the hook is installed again (some programs install their own hook late and sit in front of ours). */
  foregroundId?(): string;
  installMouse?(onClick: (click: HookClick) => boolean, onFault: (error: unknown) => void): InstalledHook;
}

/** What was measured at a stall, next to the wall-clock gap. */
export interface Stall {
  steadyMs: number;
  /** Processor time (user plus system) this process used since the last beat. */
  cpuMs: number;
  held: "released" | "kept" | "none";
}

const HELD_TEXT = { released: "held key released", kept: "held key kept", none: "no key was held" };

export const stallMessage = (gapMs: number, { steadyMs, cpuMs, held }: Stall): string =>
  `event loop blocked ${gapMs} ms (steady clock ${Math.round(steadyMs)} ms, cpu ${Math.round(cpuMs)} ms); the hook was installed again; ${HELD_TEXT[held]}`;

const processCpuMs = (): number => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

interface Options {
  /** `dwExtraInfo` of key events this app injected itself; the hook ignores them. */
  marker: number;
  pollMs?: number;
  /** A gap this long between two polls means the event loop was blocked, so Windows may have dropped the hook. */
  stallMs?: number;
  /** How often the hook is checked against the physical keyboard. */
  healthMs?: number;
  /** After a click or key ends a double-tap window the mouse hook is no longer needed this long after the last chord release. */
  clickWatchMs?: number;
  now?: () => number;
  /** A clock that wall-clock changes and sleep adjustments do not move. */
  steadyNow?: () => number;
  /** Processor time this process has used so far, in ms. */
  cpuMs?: () => number;
  /** The event loop was blocked for this many ms; the hook is installed again, and held keys that are not checkably still down are reported as released. */
  onStall?: (gapMs: number, stall: Stall) => void;
}

interface Run {
  trackers: Map<string, ChordTracker>;
  handlers: HotkeyHandlers;
  hook: InstalledHook | null;
  mouse: InstalledHook | null;
  timer: NodeJS.Timeout | undefined;
  beat: number;
  steadyBeat: number;
  cpuBeat: number;
  lastHealth: number;
  clickUntil: number;
  fg: string;
  /** A second reinstall due after a foreground change, 0 when none. */
  rearmAt: number;
}

const LLKHF_INJECTED = 0x10;
const LLKHF_EXTENDED = 0x01;
const PRIMARY = "";
/** Keys that share their code with a numpad key: only the dedicated one (extended flag) is Home, End, Page Up, Page Down. */
const NAV = new Set([0x21, 0x22, 0x23, 0x24]);

/** The code the chord tracker sees for a key: dedicated navigation keys get the extended offset. */
export const trackerCode = (vk: VirtualKey, flags: number): VirtualKey => (NAV.has(vk) && (flags & LLKHF_EXTENDED) !== 0 ? vk + EXTENDED : vk);

/**
 * The global hotkeys. The hook callback only feeds the chord trackers and returns their answer; handlers run on the next turn of the event loop,
 * so nothing a handler does can hold up the keyboard. A 100 ms timer does two jobs: it releases a chord key that is up on the real keyboard
 * while the hook never saw the release (secure desktop, lock screen), and it reinstalls the hook after the event loop was blocked long enough
 * for Windows to have silently removed it. Every few seconds a health check compares the real keyboard with what the hook has seen and reinstalls
 * it when a chord key is down on the keyboard but unknown here. Keys the hook swallowed cannot be checked that way (the system never records them), so for those
 * `resync` and the caller's own hard limit are the safety net.
 * The mouse hook exists only while a chord is held and briefly after its release, so a click can discard the press or end a double-tap window.
 */
export class KeyboardHook implements HotkeySource {
  readonly #backend: HookBackend;
  readonly #marker: number;
  readonly #pollMs: number;
  readonly #stallMs: number;
  readonly #healthMs: number;
  readonly #clickWatchMs: number;
  readonly #now: () => number;
  readonly #steadyNow: () => number;
  readonly #cpuMs: () => number;
  readonly #onStall: ((gapMs: number, stall: Stall) => void) | undefined;
  #run: Run | null = null;
  #primary: Chord | null = null;
  #extra: Readonly<Record<string, Chord>> = {};
  #grabbed: readonly VirtualKey[] = [];

  constructor(
    backend: HookBackend,
    { marker, pollMs = 100, stallMs = 250, healthMs = 5000, clickWatchMs = 800, now = Date.now, steadyNow = () => performance.now(), cpuMs = processCpuMs, onStall }: Options,
  ) {
    this.#onStall = onStall;
    this.#backend = backend;
    this.#marker = marker;
    this.#pollMs = pollMs;
    this.#stallMs = stallMs;
    this.#healthMs = healthMs;
    this.#clickWatchMs = clickWatchMs;
    this.#now = now;
    this.#steadyNow = steadyNow;
    this.#cpuMs = cpuMs;
  }

  get active(): boolean {
    return this.#run !== null;
  }

  anyKeyDown(): boolean {
    for (let vk = 1; vk < 0xff; vk++) if (vk !== 0x14 && vk !== 0x90 && vk !== 0x91 && this.#backend.keyIsDown(vk)) return true;
    return false;
  }

  start(chord: Chord, handlers: HotkeyHandlers): HotkeyStart {
    if (this.#run) return { ok: false, reason: "already-running" };
    this.#primary = chord;
    const r: Run = {
      trackers: new Map(),
      handlers,
      hook: null,
      mouse: null,
      timer: undefined,
      beat: this.#now(),
      steadyBeat: this.#steadyNow(),
      cpuBeat: this.#cpuMs(),
      lastHealth: this.#now(),
      clickUntil: 0,
      fg: this.#backend.foregroundId?.() ?? "",
      rearmAt: 0,
    };
    this.#build(r);
    try {
      r.hook = this.#install(r);
    } catch {
      r.hook?.uninstall();
      return { ok: false, reason: "hook-failed" };
    }
    r.timer = setInterval(() => this.#watch(r), this.#pollMs);
    this.#run = r;
    return { ok: true };
  }

  stop(): void {
    const r = this.#run;
    if (!r) return;
    this.#run = null;
    clearInterval(r.timer);
    r.hook?.uninstall();
    r.mouse?.uninstall();
  }

  watchClicks(onClick: () => void): (() => void) | undefined {
    if (!this.#backend.installMouse) return undefined;
    try {
      const hook = this.#backend.installMouse(
        (c) => {
          if (c.vk === 0x01 && c.down && !(c.extra === this.#marker && (c.flags & LLKHF_INJECTED) !== 0)) setImmediate(onClick);
          return false;
        },
        () => undefined,
      );
      return () => hook.uninstall();
    } catch {
      return undefined;
    }
  }

  grab(keys: readonly VirtualKey[]): void {
    this.#grabbed = keys;
    this.#run?.trackers.get(PRIMARY)?.grab(keys);
  }

  setExtraChords(chords: Readonly<Record<string, Chord>>): void {
    this.#extra = chords;
    const r = this.#run;
    if (!r) return;
    this.#build(r);
  }

  /** Rebuilds what is believed down from the physical keyboard (after a lock, wake or desktop switch). Never reports a press. */
  resync(): void {
    const r = this.#run;
    if (!r) return;
    for (const [id, t] of r.trackers)
      this.#emit(
        r,
        id,
        t.rebuild((vk) => this.#backend.keyIsDown(vk)),
      );
  }

  #build(r: Run): void {
    r.trackers = new Map();
    if (this.#primary) r.trackers.set(PRIMARY, createChordTracker(this.#primary));
    for (const [id, c] of Object.entries(this.#extra)) r.trackers.set(id, createChordTracker(c));
    r.trackers.get(PRIMARY)?.grab(this.#grabbed);
  }

  /** Installs the mouse hook while a chord is held or a click could still end a double-tap window; removes it otherwise. */
  #syncMouse(r: Run): void {
    const want = this.#backend.installMouse !== undefined && this.#now() < r.clickUntil;
    if (want && !r.mouse) {
      try {
        r.mouse = this.#backend.installMouse!(
          (c) => this.#click(r, c),
          (e) => this.#mouseFault(r, e),
        );
      } catch {
        r.mouse = null; // keyboard shortcuts keep working without it
      }
    } else if (!want && r.mouse) {
      r.mouse.uninstall();
      r.mouse = null;
    }
  }

  /** The mouse hook died: the owner decides about a full reinstall (and tells the person when that fails), and the health check retries the mouse hook meanwhile. */
  #mouseFault(r: Run, error: unknown): void {
    r.mouse = null;
    if (this.#run === r) r.handlers.onFault?.(error);
  }

  #emit(r: Run, id: string, events: HotkeyEvent[]): void {
    if (events.length === 0) return;
    setImmediate(() => {
      if (this.#run !== r) return;
      for (const e of events) r.handlers.onEvent(id === PRIMARY ? e : { ...e, chord: id });
      // Clicks matter while a chord is held (a click discards the press) and for a moment after it (a click ends a double-tap window).
      if (events.some((e) => e.kind === "down")) r.clickUntil = Infinity;
      else if (events.some((e) => e.kind === "up")) r.clickUntil = this.#now() + this.#clickWatchMs;
      else return;
      if (this.#backend.installMouse) this.#syncMouse(r);
    });
  }

  #fail(r: Run, error: unknown): void {
    if (this.#run === r) {
      this.#run = null;
      clearInterval(r.timer);
      r.mouse?.uninstall();
    }
    r.handlers.onFault?.(error);
  }

  /** Feeds every tracker; the key is swallowed when any says so. */
  #feed(r: Run, vk: VirtualKey, down: boolean): boolean {
    let swallow = false;
    let mask = false;
    for (const [id, t] of r.trackers) {
      const d = t.feed({ vk, down });
      this.#emit(r, id, d.events);
      swallow ||= d.swallow;
      mask ||= d.mask === true;
    }
    if (mask && !down) this.#backend.injectMask?.();
    return swallow;
  }

  #click(r: Run, c: HookClick): boolean {
    if (c.extra === this.#marker && (c.flags & LLKHF_INJECTED) !== 0) return false;
    return this.#feed(r, c.vk, c.down);
  }

  #install(r: Run): InstalledHook {
    return this.#backend.install(
      (k) => {
        if (k.extra === this.#marker && (k.flags & LLKHF_INJECTED) !== 0) return false;
        return this.#feed(r, trackerCode(k.vk, k.flags), k.down);
      },
      (error) => this.#fail(r, error),
    );
  }

  #reinstall(r: Run): boolean {
    r.hook?.uninstall();
    try {
      r.hook = this.#install(r);
      return true;
    } catch (error) {
      this.#fail(r, error);
      return false;
    }
  }

  #watch(r: Run): void {
    const t = this.#now();
    const gap = t - r.beat;
    r.beat = t;
    const steady = this.#steadyNow();
    const cpu = this.#cpuMs();
    const steadyMs = steady - r.steadyBeat;
    const cpuMs = cpu - r.cpuBeat;
    r.steadyBeat = steady;
    r.cpuBeat = cpu;
    if (gap > this.#stallMs) {
      this.#onStall?.(gap, { steadyMs, cpuMs, held: this.#heldAtStall(r) });
      if (!this.#reinstall(r)) return;
      // The mouse hook may have been dropped in the same stall.
      if (r.mouse) {
        r.mouse.uninstall();
        r.mouse = null;
      }
      this.#syncMouse(r);
      // Key events that arrived during the stall may have been dropped, including the release of the chord. A chord with a key that is checkably still
      // down on the keyboard is kept: the person is holding it, and ending it would cut the dictation off mid-sentence (opening a window at the first press
      // after idle blocks the loop for up to a second). If its release was lost, the release of that key ends it.
      for (const [id, tracker] of r.trackers) {
        if (this.#keeps(tracker)) continue;
        this.#emit(r, id, tracker.reset());
      }
    }
    for (const [id, tracker] of r.trackers) for (const vk of tracker.visibleHeld()) if (!this.#backend.keyIsDown(vk)) this.#emit(r, id, tracker.release(vk));
    if (r.mouse && t >= r.clickUntil) this.#syncMouse(r);
    this.#rearmOnForeground(r, t);
    if (t - r.lastHealth >= this.#healthMs) {
      r.lastHealth = t;
      this.#health(r);
    }
  }

  /** Whether a stall leaves this chord as it is: it has visible keys held and all are still down on the keyboard. */
  #keeps(tracker: ChordTracker): boolean {
    const held = tracker.visibleHeld();
    return held.length > 0 && held.every((vk) => this.#backend.keyIsDown(vk));
  }

  /** What the stall does to held keys, for the log: released wins over kept when chords differ. */
  #heldAtStall(r: Run): Stall["held"] {
    const held = [...r.trackers.values()].filter((tracker) => tracker.active || tracker.visibleHeld().length > 0);
    if (held.length === 0) return "none";
    return held.every((tracker) => this.#keeps(tracker)) ? "kept" : "released";
  }

  /** Another window came to the front: install the hook again now and once more shortly after, so a hook that program put in front of ours does not eat the first press. A held chord waits until its release. */
  #rearmOnForeground(r: Run, t: number): void {
    if (!this.#backend.foregroundId) return;
    const held = [...r.trackers.values()].some((tracker) => tracker.active || tracker.visibleHeld().length > 0);
    if (held) return;
    if (r.rearmAt > 0 && t >= r.rearmAt) {
      r.rearmAt = 0;
      this.#reinstall(r);
      return;
    }
    const fg = this.#backend.foregroundId();
    if (fg === r.fg) return;
    r.fg = fg;
    r.rearmAt = t + 300;
    this.#reinstall(r);
  }

  /** A chord key that is down on the real keyboard but unknown to the hook means the hook has stopped seeing keys: install it again. */
  #health(r: Run): void {
    if (!r.mouse) this.#syncMouse(r);
    const blind = [...r.trackers.values()].some((tracker) => tracker.unseenDown((vk) => this.#backend.keyIsDown(vk)));
    if (blind) this.#reinstall(r);
  }
}

export const createKeyboardHook = (backend: HookBackend, options: Options): KeyboardHook => new KeyboardHook(backend, options);
