import type { HudView } from "../../shared/dictation/contract";
import type { Indicator } from "../../shared/dictation/settings";

/** Space between the HUD window and the edge of the screen. The window keeps 16px of its own around the pill, so the pill sits 36px in. */
const EDGE = 20;

/** Where the pill goes in a display's work area: centred, at the top or the bottom. */
export function hudPosition(area: { x: number; y: number; width: number; height: number }, size: { width: number; height: number }, place: "top" | "bottom"): { x: number; y: number } {
  return {
    x: Math.round(area.x + (area.width - size.width) / 2),
    y: place === "top" ? area.y + EDGE : area.y + area.height - size.height - EDGE,
  };
}

/**
 * Whether a view is drawn when the indicator is switched off. Off hides the recording, transcribing and ready pills; anything the person has to read or
 * answer (a failure, a message, a button) still shows, because those are not the recording indicator. The skip button of the rewrite is one of them: the
 * cancel key is taken while it shows.
 */
export function drawn(indicator: Indicator, view: HudView): boolean {
  if (indicator !== "off") return true;
  return !(view.kind === "recording" || (view.kind === "transcribing" && !view.skip && !view.sending) || view.kind === "ready" || view.kind === "pasted");
}

/**
 * How the HUD window treats the mouse for a view. "forward": a pill with a button (a recording's too, a failure's, a notice's Undo or Remember, skip and
 * sending-cancel), or a Pasted/Copied pill (hover holds it), takes it only while the pointer is over the pill (the page reports that), everything else
 * falls through. "ignore": everything falls through.
 */
export function mouseMode(view: HudView): "forward" | "ignore" {
  const button = ((view.kind === "error" || view.kind === "notice") && !!view.action) || (view.kind === "transcribing" && (!!view.skip || !!view.sending));
  return button || view.kind === "recording" || view.kind === "pasted" || view.kind === "copied" ? "forward" : "ignore";
}
