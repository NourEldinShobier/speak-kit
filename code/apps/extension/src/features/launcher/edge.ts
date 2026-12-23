import { icon } from "@speakkit/ui/vanilla";
import { MARGIN, TAB_HEIGHT, tabTop } from "./edge-model";
import type { Surface } from "./types";

/**
 * The resting tab: a small tab on the right edge, shown only while idle (reading controls are the bottom player in player/dock.ts).
 * Click or Enter opens the player paused (nothing is read until Play or Talk);dragging moves it up and down and the height is persisted on release.
 */
export class EdgeLauncher {
  private tab: HTMLElement | null = null;
  private key = "";
  private tabY: number | null = null;
  private dragged = false;
  private readonly s: Surface;

  constructor(s: Surface) {
    this.s = s;
  }

  private get m() {
    return this.s.model();
  }

  render() {
    const m = this.m;
    const show = !!m.launcher && !m.readerOpen && m.status === "idle";
    const key = `${show}|${m.dark}`;
    if (key === this.key) return;
    this.key = key;
    this.tab?.remove();
    this.tab = null;
    if (show) this.buildTab();
  }

  destroy() {
    this.tab?.remove();
  }

  reposition() {
    if (this.tab) this.tab.style.top = `${this.top()}px`;
  }

  private top(): number {
    return tabTop(this.tabY ?? this.m.launcher!.y, this.s.shell.height);
  }

  private buildTab() {
    const t = document.createElement("div");
    t.className = "sk-tab";
    t.dataset.sk = "launcher-tab";
    t.setAttribute("role", "button");
    t.tabIndex = 0;
    t.setAttribute("aria-label", "Open the player");
    t.title = "Open the player";
    t.style.top = `${this.top()}px`;
    t.append(icon("chevron-left", 10));
    this.drag(t);
    t.addEventListener("pointerenter", () => this.s.hd.warm("hover"));
    t.addEventListener("click", () => {
      if (!this.dragged) this.s.hd.openPlayer();
    });
    t.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      this.s.hd.openPlayer();
    });
    this.s.shell.root.append(t);
    this.tab = t;
  }

  private drag(el: HTMLElement) {
    let start: { y: number; tab: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      start = { y: e.clientY, tab: this.top() };
      this.dragged = false;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (Math.abs(e.clientY - start.y) > 4) this.dragged = true;
      if (!this.dragged) return;
      const H = this.s.shell.height;
      const top = Math.min(Math.max(MARGIN, start.tab + e.clientY - start.y), H - TAB_HEIGHT - MARGIN);
      this.tabY = top / H;
      this.reposition();
    });
    const end = () => {
      if (!start) return;
      start = null;
      if (this.dragged && this.tabY !== null) this.s.hd.moveLauncher(this.tabY);
      setTimeout(() => {
        this.dragged = false;
      }, 0);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }
}
