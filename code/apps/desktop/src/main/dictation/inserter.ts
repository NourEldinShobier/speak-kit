import { profileFor } from "./app-profile";
import { runsCommandOnEnter } from "./terminals";
import type { ProgramVersions } from "./program-version";
import { createRestoreGuard, type ClipboardPort, type RestoreGuard } from "./restore-guard";
import type { AppOverride, CopyReason, ForegroundInfo, InputPort, InsertOptions, InsertResult, PasteKey, PasteProfile } from "./types";

interface Deps {
  input: InputPort;
  clip: ClipboardPort;
  /** Read at every insert, so a change in the settings applies to the next paste. */
  overrides?: readonly AppOverride[] | (() => readonly AppOverride[]) | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  /** False on a platform without key injection: every insert then only copies. */
  supported?: boolean | undefined;
  /** Looks up the version of the browser in front, for the rule about Chromium versions that ignore a paste. */
  versions?: Pick<ProgramVersions, "lookup"> | undefined;
  /** True while keys are being typed, false when that ends: the cancel key is only taken from the program in front for that time. */
  onTyping?: ((on: boolean) => void) | undefined;
}

/** How long to wait for the user to let go of Shift, Alt and Win before giving up and copying instead: Ctrl+V with Shift held is a different shortcut. */
const MODIFIER_WAIT_MS = 1500;
const MODIFIER_POLL_MS = 10;
/** Between the text and the Enter, so the program has taken the paste before it sends. */
const SUBMIT_WAIT_MS = 100;
/** Longest one insert may hold the queue: after it the next insert starts, so one stuck paste cannot block the rest. */
const RUN_MS = 20_000;

const pasteKey = (shortcut: PasteProfile["shortcut"]): PasteKey => (shortcut === "ctrl-shift-v" || shortcut === "shift-insert" ? shortcut : "ctrl-v");
const copied = (reason: CopyReason): InsertResult => ({ status: "copied", reason });
/** Set when a run outlived RUN_MS: the queue moved on, so the run must not send a key or touch the clipboard any more. */
interface Run {
  abandoned: boolean;
}

/** One insert on its way into the window it was aimed at. */
interface Paste {
  text: string;
  fg: ForegroundInfo;
  opts: InsertOptions;
  run: Run;
}

const clipboardFailed: InsertResult = { status: "failed", reason: "clipboard-unavailable" };

/**
 * Gets text into the focused field of another program: copy, Ctrl+V as scan codes, put the old clipboard back. Every way the paste cannot be trusted
 * (other window, higher-rights window, keys refused, keys still held) ends with the text on the clipboard and a result that says so, never a
 * claim of success. Calls run one after another, so two dictations that finish together paste in order.
 */
export class Inserter {
  readonly #input: InputPort;
  readonly #clip: ClipboardPort;
  readonly #overrides: () => readonly AppOverride[];
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #supported: boolean;
  readonly #onTyping: (on: boolean) => void;
  readonly #versions: Pick<ProgramVersions, "lookup"> | undefined;
  readonly #guard: RestoreGuard;
  #chain: Promise<unknown> = Promise.resolve();
  #stopTyping = false;
  /** The run that holds the queue now; a late run that is no longer it leaves the clipboard to the run that is. */
  #current: Run | undefined;

  constructor({ input, clip, overrides, supported = true, onTyping, versions, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Deps) {
    this.#input = input;
    this.#clip = clip;
    this.#overrides = typeof overrides === "function" ? overrides : () => overrides ?? [];
    this.#sleep = sleep;
    this.#supported = supported;
    this.#onTyping = onTyping ?? (() => undefined);
    this.#versions = versions;
    this.#guard = createRestoreGuard(clip);
  }

  insert(text: string, opts: InsertOptions = {}): Promise<InsertResult> {
    let release!: () => void;
    const stuck = new Promise<void>((resolve) => (release = resolve));
    const result = this.#chain.then(() => {
      // A run that never ends (clipboard or window call that hangs) must not hold back every later paste.
      const run: Run = { abandoned: false };
      this.#current = run;
      const timer = setTimeout(() => {
        run.abandoned = true;
        release();
      }, RUN_MS);
      return this.#run(text, opts, run).finally(() => clearTimeout(timer));
    });
    // The caller gets any error from `result`; the queue only has to move on.
    this.#chain = Promise.race([
      result.then(
        () => undefined,
        () => undefined,
      ),
      stuck,
    ]);
    return result;
  }

  /** Ends typing that is in progress after the piece being sent; the whole text then stays on the clipboard. Does nothing when nothing is being typed. */
  cancelTyping(): void {
    this.#stopTyping = true;
  }

  /** Resolves once the old clipboard is back (or will never be restored). */
  settled(): Promise<void> {
    return this.#guard.settled();
  }

  flush(): Promise<void> {
    return this.#guard.flush();
  }

  async #run(text: string, opts: InsertOptions, run: Run): Promise<InsertResult> {
    this.#stopTyping = false;
    if (!this.#supported) return this.#copyOnly(text, "unsupported-platform");
    const seen = this.#input.foreground();
    const version = await this.#versions?.lookup(seen);
    const fg = seen && version ? { ...seen, version } : seen;
    if (opts.mode === "copy" || profileFor(fg, this.#overrides()).shortcut === "copy") return this.#copyOnly(text, "copy-only");
    const blocked = this.#veto(fg, opts.target);
    if (blocked === "password-field") return { status: "refused", reason: blocked };
    if (blocked || !fg) return this.#copyOnly(text, blocked ?? "no-foreground");
    if (run.abandoned) return clipboardFailed;
    return this.#send({ text, fg, opts, run });
  }

  /** A run that resumes after its time is over sends no key; whatever it staged is put back (only while the clipboard still holds our text) unless a newer run is using the clipboard. */
  async #late(run: Run): Promise<InsertResult> {
    if (this.#current === run) await this.#guard.flush();
    return clipboardFailed;
  }

  /** Reasons not to send keys to this window at all, before the clipboard is touched. */
  #veto(fg: ForegroundInfo | null, target: string | undefined): CopyReason | "password-field" | null {
    if (!fg) return "no-foreground";
    if (target !== undefined && fg.hwnd !== target) return "foreground-changed";
    if (fg.elevated) return "elevated-target";
    if (this.#input.passwordFocused()) return "password-field";
    return this.#input.secureInput?.() ? "secure-input" : null;
  }

  async #send(paste: Paste): Promise<InsertResult> {
    const { text, fg, opts, run } = paste;
    const profile = profileFor(fg, this.#overrides());
    // A clipboard that cannot be put back (copied files) is left alone: the text is typed instead of pasted.
    const forced = opts.mode === "type" || profile.shortcut === "type";
    // The clipboard check and the wait for released modifiers do not depend on each other, so they run together.
    const [restorable, released] = await Promise.all([forced || opts.mode === "keep" ? undefined : this.#clip.restorable?.(), this.#releaseModifiers()]);
    const typing = forced || restorable === false;
    if (run.abandoned) return clipboardFailed;
    if (!released) return this.#copyOnly(text, "modifiers-held");
    if (!typing && !(await this.#stage(text))) return clipboardFailed;
    if (run.abandoned) return typing ? clipboardFailed : this.#late(run);
    return this.#deliver(paste, profile, typing);
  }

  /** The keys themselves, once the text is ready: typed, or pasted from the clipboard. */
  async #deliver(paste: Paste, profile: PasteProfile, typing: boolean): Promise<InsertResult> {
    const { text, fg, opts, run } = paste;
    if (profile.preDelayMs) await this.#sleep(profile.preDelayMs);
    if (run.abandoned) return typing ? clipboardFailed : this.#late(run);
    if (this.#input.foreground()?.hwnd !== fg.hwnd) return this.#keepCopy(text, typing, "foreground-changed");
    if (typing) {
      const typed = await this.#typeIn(text);
      if (typed.status === "typed") await this.#submit(paste);
      return typed;
    }
    if (!this.#input.pressPaste(pasteKey(profile.shortcut))) return this.#keepCopy(text, false, "keys-rejected");
    if (opts.mode === "keep") this.#guard.keep();
    else this.#guard.restoreAfter(profile.restoreDelayMs);
    await this.#submit(paste);
    return { status: "pasted" };
  }

  /** Presses Enter after the text when asked: never in a terminal or a code editor with one built in (it would run a command), never in Speak Kit itself, never in another window than the one that got the text. */
  async #submit({ text, fg, opts, run }: Paste): Promise<void> {
    if (!opts.submit || !this.#input.pressEnter || !text.trim() || fg.pid === process.pid || runsCommandOnEnter(fg.exe)) return;
    const { shortcut, preDelayMs } = profileFor(fg, this.#overrides());
    if (shortcut === "ctrl-shift-v" || shortcut === "shift-insert") return;
    // The cancel key is taken for the wait too: the key hook does not report it otherwise when a mouse button is the dictation key.
    this.#onTyping(true);
    try {
      await this.#sleep(Math.max(SUBMIT_WAIT_MS, preDelayMs));
    } finally {
      this.#onTyping(false);
    }
    // Esc during the wait holds the message back.
    if (run.abandoned || this.#stopTyping || this.#input.foreground()?.hwnd !== fg.hwnd || this.#input.heldModifiers().length) return;
    this.#input.pressEnter();
  }

  /** Types the text; when it is stopped or refused part way, the whole text is left on the clipboard. */
  async #typeIn(text: string): Promise<InsertResult> {
    this.#onTyping(true);
    let how: Awaited<ReturnType<InputPort["type"]>>;
    try {
      how = await this.#input.type(text, () => this.#stopTyping);
    } finally {
      this.#onTyping(false);
    }
    this.#stopTyping = false;
    if (how === "done") return { status: "typed" };
    return this.#keepCopy(text, true, how === "stopped" ? "typing-stopped" : "keys-rejected");
  }

  async #stage(text: string): Promise<boolean> {
    try {
      await this.#guard.stage(text);
      return true;
    } catch {
      await this.#guard.flush();
      return false;
    }
  }

  async #releaseModifiers(): Promise<boolean> {
    for (let waited = 0; waited <= MODIFIER_WAIT_MS; waited += MODIFIER_POLL_MS) {
      if (this.#input.heldModifiers().length === 0) return true;
      await this.#sleep(MODIFIER_POLL_MS);
    }
    return false;
  }

  async #copyOnly(text: string, reason: CopyReason): Promise<InsertResult> {
    try {
      await this.#clip.writeText(text);
    } catch {
      return clipboardFailed;
    }
    return copied(reason);
  }

  /** The paste did not happen: the text stays on the clipboard (put there now when typing never staged it). */
  async #keepCopy(text: string, typing: boolean, reason: CopyReason): Promise<InsertResult> {
    if (typing) return this.#copyOnly(text, reason);
    this.#guard.keep();
    return copied(reason);
  }
}

export const createInserter = (deps: Deps): Inserter => new Inserter(deps);
