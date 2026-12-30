import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Button, DropdownMenu, DropdownMenuItem, Icon, IconButton, Kbd } from "@speakkit/ui";
import { findConflict, type Slot } from "../../../shared/dictation/conflicts";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { hotkeyLabels, usesAdvancedKey } from "../../../shared/dictation/keys";
import { interpretKeys, type Refusal } from "../../../shared/dictation/recorder-model";
import { useT } from "../../i18n";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/main";
import { dictation, platformName } from "./api";
import { allShortcuts, conflictText } from "./shortcuts-model";

/** What the line under a recorder says. */
export type RecorderNote = { kind: "refused"; text: string } | { kind: "conflict"; text: string } | { kind: "saving" } | { kind: "saved" } | { kind: "failed" };

interface CaptureHandlers {
  keys(hotkey: string, advanced: boolean): void;
  refused(why: Refusal | null): void;
  stop(): void;
}

/** While `active`, the keys held together are collected; when the last one is released they become a shortcut (or a refusal). Escape stops. */
function useKeyCapture(active: boolean, handlers: CaptureHandlers): void {
  const keys = useEffectEvent(handlers.keys);
  const refused = useEffectEvent(handlers.refused);
  const stop = useEffectEvent(handlers.stop);
  useEffect(() => {
    if (!active) return;
    const held = new Set<string>();
    const seen = new Set<string>();
    let altGraph = false;
    const swallow = (e: KeyboardEvent) => (e.preventDefault(), e.stopPropagation());
    const down = (e: KeyboardEvent) => {
      swallow(e);
      if (e.code === "Escape") return stop();
      held.add(e.code);
      seen.add(e.code);
      altGraph ||= e.getModifierState?.("AltGraph") === true;
      refused(null);
    };
    const up = (e: KeyboardEvent) => {
      swallow(e);
      held.delete(e.code);
      if (held.size > 0 || seen.size === 0) return;
      const r = interpretKeys([...seen], { altGraph });
      seen.clear();
      altGraph = false;
      if (r.ok) keys(r.hotkey, r.advanced);
      else refused(r.refusal);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [active]);
}

/** Waits for a press on the mouse; the button pressed becomes the shortcut. Leaving the page ends the wait. */
function useMouseLearn(commit: (value: string) => Promise<void>, setNote: (n: RecorderNote | null) => void) {
  const [learning, setLearning] = useState(false);
  useEffect(() => (learning ? () => void dictation.cancelLearnButton() : undefined), [learning]);
  const start = async () => {
    setNote(null);
    setLearning(true);
    const r = await dictation.learnButton();
    setLearning(false);
    if (r.ok) void commit(r.id);
    else if (r.reason !== "cancelled") setNote({ kind: "refused", text: at(MOUSE_FAILED[r.reason]) });
  };
  return { learning, start: () => void start(), cancel: () => void dictation.cancelLearnButton() };
}

interface Props {
  /** With `status`, the slot is checked against the other shortcuts; a recorder without them leaves both out. */
  slot?: Slot;
  /** Accessible name of the control group, for example "Dictation shortcut". */
  label: string;
  /** The stored shortcut; "" is not set. */
  value: string;
  status?: DictationStatus;
  /** Saves the shortcut; resolves with the status after the save. The page shows Saved only after this resolves. */
  save(value: string): Promise<DictationStatus | void>;
  /** The value Restore default goes back to; the button is hidden while it is already in use. */
  restore?: string;
  /** Called with the keys of a shortcut that needs the advanced warning before it is saved. */
  confirmAdvanced?: (hotkey: string) => Promise<boolean>;
  onRecording?: (on: boolean) => void;
  /** Offers a Logitech mouse button as the shortcut (Windows only), next to the keys. */
  mouseOnly?: boolean;
  mouse?: boolean;
  /** The row shows problems itself (its description line); the recorder then draws no line of its own. */
  onProblem?: (text: string | null) => void;
}

const MOUSE_FAILED = { unavailable: "sct.noMouse", timeout: "sct.noPress" } as const;

const REFUSAL_KEYS = { unsupported: "sct.unsupported", altgr: "sct.altgr", "needs-key": "sct.needsKey", "too-many": "sct.tooMany" } as const satisfies Record<Refusal, string>;

const refusalText = (why: Refusal): string => at(why === "needs-key" && platformName() === "darwin" ? "sct.macKey" : REFUSAL_KEYS[why]);

const Chips = ({ value }: { value: string }) => (
  <span className="dict-hotkey__chips" dir="ltr">
    {hotkeyLabels(value, platformName()).map((k) => (
      <Kbd key={k}>{k}</Kbd>
    ))}
  </span>
);

function RecordingRow({ label, prompt, stop, line }: { label: string; prompt: string; stop(): void; line: ReactNode }) {
  return (
    <div className="dict-hotkey" role="group" aria-label={label}>
      <div className="dict-hotkey__field" role="status" aria-live="polite">
        <i className="dict-hotkey__dot" />
        {prompt}
      </div>
      <Button onClick={stop}>{at("vp.cancel")}</Button>
      {line}
    </div>
  );
}

function problemText(note: RecorderNote | null): string | null {
  if (!note || note.kind === "saving" || note.kind === "saved") return null;
  if (note.kind === "conflict") return at("err.shortcutDuplicate");
  return note.kind === "failed" ? at("x.saveFailed") : note.text;
}

/**
 * One shortcut as keycaps and Change, a recorder while changing, and a line for the result: refused keys, a clash with another shortcut, saving, saved,
 * could not save. The row has a fixed width so the buttons never move while the state changes.
 */
export function HotkeyRecorder({ slot, label, value, status, save, restore, confirmAdvanced, onRecording, mouse, mouseOnly, onProblem }: Props) {
  const [recording, setRecordingState] = useState(false);
  const [note, setNote] = useState<RecorderNote | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const setRecording = (on: boolean) => (setRecordingState(on), onRecording?.(on));
  const stop = () => (setRecording(false), setNote(null));

  const commit = async (next: string) => {
    const other = slot && status ? findConflict(allShortcuts(status), slot, next) : undefined;
    // A row that shows the problem itself goes back to rest with it (N-SL3); the others keep listening.
    if (other) return (onProblem && setRecording(false), setNote({ kind: "conflict", text: conflictText(next, other) }));
    if (usesAdvancedKey(next) && confirmAdvanced && !(await confirmAdvanced(next))) return stop();
    setRecording(false);
    setNote({ kind: "saving" });
    try {
      const after = await save(next);
      if (after?.rejected && after.rejected.slot === slot) return setNote({ kind: "conflict", text: conflictText(next, after.rejected.with) });
      setNote({ kind: "saved" });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setNote((n) => (n?.kind === "saved" ? null : n)), 2500);
    } catch {
      setNote({ kind: "failed" });
    }
  };

  const mouseLearn = useMouseLearn(commit, setNote);

  useKeyCapture(recording, {
    keys: (hotkey) => void commit(hotkey),
    refused: (why) => setNote(why ? { kind: "refused", text: refusalText(why) } : null),
    stop,
  });

  const problem = problemText(note);
  const report = useEffectEvent((text: string | null) => onProblem?.(text));
  useEffect(() => report(problem), [problem]);

  const line = !onProblem && note && <RecorderLine note={note} value={value} ready={status?.hotkeyReady ?? true} />;
  if (recording) return <RecordingRow label={label} prompt={at("x.pressKeys")} stop={stop} line={line} />;
  if (mouseLearn.learning) return <RecordingRow label={label} prompt={at("x.pressMouse")} stop={mouseLearn.cancel} line={line} />;
  return (
    <div className="dict-hotkey" role="group" aria-label={label}>
      <Resting
        label={label}
        value={value}
        restore={restore}
        start={() => (setNote(null), setRecording(true))}
        mouse={mouse && platformName() === "win32" ? mouseLearn.start : undefined}
        commit={(v) => void commit(v)}
        mouseOnly={mouseOnly}
      />
      {line}
    </div>
  );
}

interface RestingProps {
  label: string;
  value: string;
  restore: string | undefined;
  start(): void;
  /** Learns a mouse button; absent where the shortcut cannot be one. */
  mouse: (() => void) | undefined;
  commit(value: string): void;
  /** Only the mouse button, for a row of its own. */
  mouseOnly?: boolean | undefined;
}

/** The row when nothing is being recorded: keycaps with Change (and Restore default), or Not set with an add button. */
function Resting({ label, value, restore, start, mouse, commit, mouseOnly }: RestingProps) {
  const { t } = useT();
  const button = mouse && (
    <Button aria-label={at("x.mouseFor", { label })} onClick={mouse}>
      {at("dp.mouse")}
    </Button>
  );
  if (mouseOnly) return <>{button}</>;
  // Under 900 px the button moves into the row's "..." menu (CSS shows one of the two).
  const mouseButton = mouse && (
    <>
      <span className="dict-hotkey__wide">{button}</span>
      <span className="dict-hotkey__menu">
        <DropdownMenu trigger={<IconButton name="dots" label={`${t("shortcuts.change")}: ${label}`} />}>
          <DropdownMenuItem onSelect={mouse}>{at("dp.mouse")}</DropdownMenuItem>
        </DropdownMenu>
      </span>
    </>
  );
  if (!value)
    return (
      <>
        <span className="dict-hotkey__unset">{at("x.notSet")}</span>
        <Button aria-label={`${t("shortcuts.set")}: ${label}`} onClick={start}>
          {t("shortcuts.set")}
        </Button>
        {mouseButton}
      </>
    );
  return (
    <>
      <Chips value={value} />
      <Button aria-label={`${t("shortcuts.change")} ${label}`} onClick={start}>
        {t("shortcuts.change")}
      </Button>
      {mouseButton}
      {restore !== undefined && value !== restore && (
        <Button aria-label={`${at("x.restore")} ${label}`} onClick={() => commit(restore)}>
          {at("x.restore")}
        </Button>
      )}
    </>
  );
}

function RecorderLine({ note, value, ready }: { note: RecorderNote; value: string; ready: boolean }) {
  switch (note.kind) {
    case "refused":
    case "conflict":
      return (
        <span className="dict-hotkey__problem" role="alert">
          {note.text}
        </span>
      );
    case "saving":
      return (
        <span className="dict-hotkey__note" role="status">
          {at("x.saving")}
        </span>
      );
    case "saved":
      return (
        <span className="dict-hotkey__note dict-hotkey__note--ok" role="status">
          <Icon name="check" size={12} /> {ready ? at("x.savedTry", { keys: `\u2066${hotkeyLabels(value, platformName()).join(" ")}\u2069` }) : at("x.savedWait")}
        </span>
      );
    case "failed":
      return (
        <span className="dict-hotkey__problem" role="alert">
          {at("x.saveFailed")}
        </span>
      );
  }
}
