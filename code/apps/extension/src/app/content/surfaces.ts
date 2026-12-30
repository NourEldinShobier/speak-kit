import type { SiteRule } from "@speakkit/protocol";
import type { Settings } from "../../features/settings";
import type { UiModel } from "../../shared/ui-types";

/** Which surfaces the settings and the site rule allow. */
export function allowedSurfaces(s: Settings, rule: SiteRule | undefined, tab: { frame: boolean; dismissed: boolean; engaged: boolean }) {
  const off = rule === "hide-controls" || rule === "never-read" || tab.dismissed;
  if (tab.frame) return { showDock: false, alwaysDock: false, launcher: null, showBubble: s.show.bubble && !off, showGutter: false };
  return {
    showDock: s.show.dock && !off,
    alwaysDock: rule === "always-dock" && !tab.dismissed,
    launcher: s.launcher.enabled && !off ? s.launcher : null,
    showBubble: s.show.bubble && !off,
    showGutter: s.show.gutter && !off && tab.engaged,
  };
}

/** Whether the model has anything to show, so the UI is worth creating. */
export function wantsUi(m: UiModel) {
  return !!m.launcher || m.alwaysDock || m.showBubble || m.showGutter || (m.showDock && m.status !== "idle") || m.status === "error";
}
