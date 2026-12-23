import type { IconName } from "@speakkit/ui";
import { h, menu, menuItem } from "@speakkit/ui/vanilla";
import type { Shell, UiHandlers, UiModel } from "../../shared/ui-types";
import { errorText } from "../connection";

interface DockMenu {
  m: UiModel;
  /** Compact player: paragraph and voice controls live here. */
  fold: boolean;
  shell: Shell;
  hd: UiHandlers;
  voice: () => void;
  details: () => void;
  dismiss: () => void;
}

type Entry = [sk: string, label: string, icon: IconName, run: () => void];

/** The dock's "More" menu. */
export function dockMenu({ m, fold, shell, hd, voice, details, dismiss }: DockMenu): HTMLElement {
  const failed = m.status === "error";
  const retry = failed && errorText(m.error?.code).actions.includes("open-app");
  const folded: Entry[] = [
    ["menu-prev", "Previous paragraph", "player-skip-back", () => hd.prevBlock()],
    ["menu-next", "Next paragraph", "player-skip-forward", () => hd.nextBlock()],
    ["menu-voice", m.voiceName ? `Voice · ${m.voiceName}` : "Voice", "microphone", voice],
  ];
  const always: Entry[] = [
    ["menu-settings", "Settings", "settings", () => hd.openOptions()],
    ["menu-close", "Close", "x", dismiss],
    ["menu-hide-tab", "Hide for this tab", "eye-off", () => hd.closeTab()],
    ["menu-hide-site", "Hide on this site", "world", () => hd.hideOnSite()],
  ];
  const entries: Entry[] = [
    ...(retry ? [["dock-retry", "Retry", "refresh", () => hd.retry()] satisfies Entry] : []),
    ...(failed ? [["dock-details", "Details", "adjustments", details] satisfies Entry] : []),
    ...(fold ? folded : []),
    ...always,
  ];
  const el = menu(
    ...entries.map(([, label, icon, run]) =>
      menuItem({
        label,
        icon,
        onSelect: () => {
          shell.closePopover();
          run();
        },
      }),
    ),
  );
  el.classList.add("sk-menu");
  const buttons = el.querySelectorAll<HTMLElement>("button");
  buttons[buttons.length - 2]!.before(h("div", { class: "sk-msep", role: "separator" }));
  buttons.forEach((b, i) => (b.dataset.sk = entries[i]![0]));
  return el;
}
