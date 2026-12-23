import type { DictationDeps, DictationErrorCode, DictationState, Notice, Unsubscribe } from "./types";

const ERROR_MS = 4000;
const NOTICE_MS = 1200;
/** The "Cancelled" notice with its Undo button stays 10 seconds (see flashMs). */
const UNDO_NOTICE_MS = 10_000;
const flashMs = (notice: Notice): number => {
  if (notice.kind === "cancelled" && notice.undoable) return UNDO_NOTICE_MS;
  return notice.kind === "no-speech" ? 2000 : NOTICE_MS;
};

type Flash = { error: DictationErrorCode; owner?: string } | { notice: Notice };

/** The error or notice on show for a time, and the offer to undo a cancel. */
export class Notices {
  private flashed: Flash | undefined;
  private cancelFlash: Unsubscribe | undefined;
  /** Running while the Undo notice is on offer: a later take's progress and "inserted" notice do not replace it. */
  private undoOffer: Unsubscribe | undefined;
  private readonly clock: DictationDeps["clock"];
  private readonly changed: () => void;

  constructor(clock: DictationDeps["clock"], changed: () => void) {
    this.clock = clock;
    this.changed = changed;
  }

  flash(what: Flash): void {
    if ("notice" in what && what.notice.kind === "cancelled" && what.notice.undoable) {
      this.endUndoOffer();
      this.undoOffer = this.clock.after(UNDO_NOTICE_MS, () => {
        this.undoOffer = undefined;
        this.changed();
      });
    }
    this.cancelFlash?.();
    this.flashed = what;
    const ms = "error" in what ? ERROR_MS : flashMs(what.notice);
    this.cancelFlash = this.clock.after(ms, () => {
      this.flashed = undefined;
      this.changed();
    });
    this.changed();
  }

  /** Takes the error or notice off show; its timer is left running. */
  forget(): void {
    this.flashed = undefined;
  }

  stopTimer(): void {
    this.cancelFlash?.();
  }

  endUndoOffer(): void {
    this.undoOffer?.();
    this.undoOffer = undefined;
  }

  /** The Undo notice, while it is on offer. Errors and other notices still show for their time, then it is back. */
  offeredUndo(): DictationState | undefined {
    if (this.undoOffer && (!this.flashed || ("notice" in this.flashed && this.flashed.notice.kind === "inserted"))) return { status: "idle", notice: { kind: "cancelled", undoable: true } };
    return undefined;
  }

  /** Nothing under way: the error or notice still on show, or plain idle. */
  restingState(): DictationState {
    if (this.flashed && "error" in this.flashed) return { status: "error", code: this.flashed.error, ...(this.flashed.owner && { owner: this.flashed.owner }) };
    return this.flashed ? { status: "idle", notice: this.flashed.notice } : { status: "idle" };
  }
}
