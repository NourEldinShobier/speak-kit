import type { Notices } from "./notices";
import type { Session, SessionEvent } from "./session";
import type { Settings } from "./settings";
import type { DictationDeps } from "./types";

interface Guard {
  capture: Session["capture"]["kind"];
  settings: Settings;
  deps: DictationDeps;
  notices: Notices;
}

/** True when a press that would begin a recording must wait because another feature has the microphone. */
function micTaken(event: SessionEvent, { capture, settings, deps, notices }: Guard): boolean {
  const owner = deps.micOwner?.();
  if (!owner || (capture !== "idle" && capture !== "armed")) return false;
  const begins = event.type === "start" || (event.type === "key" && event.down && !!event.key && (event.key === settings.hotkey || event.key === settings.secondKey));
  if (begins) notices.flash({ error: "mic-in-use", owner });
  return begins;
}

/** A press that would begin a recording the app cannot take (the speech model lacks the second language). */
function refused(event: SessionEvent, { capture, deps }: Guard): boolean {
  if (event.type !== "key" || !event.down || !event.key || (capture !== "idle" && capture !== "armed")) return false;
  return !!deps.refuse?.(event.key);
}

export const blockedPress = (event: SessionEvent, guard: Guard): boolean => micTaken(event, guard) || refused(event, guard);
