import type { VoiceProblem, VoiceView } from "@speakkit/protocol";
import { button, h, icon } from "@speakkit/ui/vanilla";
import { modeSwitch } from "../../shared/mode-switch";
import type { Shell } from "../../shared/ui-types";
import { PROBLEMS, type PillAction } from "./errors";
import { announcement, dotLevel, pillText, usageLine } from "./pill-text";
import { COLS, COLS_NARROW, ROWS, gridPattern } from "./grid";

/** What the pill's buttons ask for. */
export interface PillHandlers {
  mute(on: boolean): void;
  /** mute or unmute the voice of Speak Kit itself (the headphones button) */
  deafen?(on: boolean): void;
  /** the current deafen state, owned by the page controller */
  deafened?(): boolean;
  end(): void;
  /** the Read side of the switch: leave the conversation for the player */
  read?(): void;
  /** the Talk side on a finished or failed bar: start again */
  talk?(): void;
  /** the action button of a notice, or "keep-going" / "talk-again" */
  act(action: PillAction | "keep-going" | "talk-again"): void;
}

const NARROW_PX = 400;
const NOTICE_PHASES = new Set<VoiceView["phase"]>(["listening", "idle", "thinking", "speaking"]);
const TICK_MS = 100;
/** How long the "Ended" note stays. Problems stay until the user acts. */
const ENDED_MS = 3000;
/** The voice bar at the bottom centre of the page: mute, a 15 x 4 dot grid and the end button; error and notice pills take its place. */
export class VoicePill {
  private el: HTMLElement | null = null;
  /** The one live region of the pill: it outlives every rebuild of the pill, so a screen reader hears each change ("Conversation ended", an error, "Reconnecting", "Still there?"). */
  private readonly live = h("div", { class: "sk-sr", role: "status", "aria-live": "polite", "data-sk": "voice-live" });
  private dots: HTMLElement[] = [];
  private tones: number[] = [];
  private mute: HTMLButtonElement | null = null;
  private deaf: HTMLButtonElement | null = null;
  private hint: HTMLElement | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private endedTimer: ReturnType<typeof setTimeout> | undefined;
  private tick = 0;
  private lvl = 0;
  private key = "";
  private view: VoiceView = { phase: "connecting", muted: false };
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)");

  private readonly shell: Shell;
  private readonly hd: PillHandlers;
  constructor(shell: Shell, hd: PillHandlers) {
    this.shell = shell;
    this.hd = hd;
    shell.root.append(this.live);
    document.addEventListener("keydown", this.onKey, true);
  }

  /** Esc and Alt+Shift+V end voice mode while a bar is up. */
  private readonly onKey = (e: KeyboardEvent) => {
    if (!this.el || this.view.phase === "ended" || e.isComposing) return; // IME composition keeps its own Esc
    if (e.key === "Escape" || (e.altKey && e.shiftKey && e.code === "KeyV")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.hd.end();
    }
  };

  private get cols() {
    return this.shell.width < NARROW_PX ? COLS_NARROW : COLS;
  }

  /** `notice` is a problem of the page (it changed) shown over a conversation that is still open: only over the grid phases, never over a warning, a reconnect or an error. */
  render(view: VoiceView, notice?: VoiceProblem) {
    this.view = view;
    const problem = view.problem ?? (NOTICE_PHASES.has(view.phase) ? notice : undefined);
    const key = problem ? `p:${problem}` : this.shape(view);
    if (key !== this.key || !this.el) this.build(key, problem);
    if (view.phase === "ended") this.endedTimer ??= setTimeout(() => this.hd.end(), ENDED_MS);
    else {
      clearTimeout(this.endedTimer);
      this.endedTimer = undefined;
    }
    this.patch(problem);
  }

  /** Which pill the phase gets: the notice phases have their own, every other phase is the grid. */
  private shape(v: VoiceView) {
    if (v.phase === "ended") return usageLine(v) ? "ended:usage" : "ended";
    return v.phase === "reconnecting" || v.phase === "idle-warning" || v.phase === "cost-warning" ? v.phase : `grid:${this.cols}`;
  }

  /** The microphone or voice level, 0 to 1. */
  level(v: number) {
    this.lvl = v;
    if (this.key.startsWith("grid")) this.draw();
  }

  /** The dark hint under the pill on a first conversation. */
  showHint(text: string) {
    this.hint?.remove();
    this.hint = h("div", { class: "sk-vp-hint", role: "note" }, text);
    this.shell.root.append(this.hint);
  }
  hideHint() {
    this.hint?.remove();
    this.hint = null;
  }

  destroy() {
    document.removeEventListener("keydown", this.onKey, true);
    clearInterval(this.timer);
    clearTimeout(this.endedTimer);
    this.el?.remove();
    this.live.remove();
    this.hint?.remove();
    this.el = this.hint = null;
  }

  private build(key: string, problem: VoiceProblem | undefined) {
    this.key = key;
    const hadFocus = !!this.el && (this.shell.root.getRootNode() as ShadowRoot).activeElement?.closest(".sk-vp") === this.el;
    const el = h("div", { class: "sk-vp", "data-sk": "voice-pill" });
    const modes = modeSwitch("talk", { read: () => this.hd.read?.(), talk: () => {} }, { read: "voice-read", talk: "voice-talk" });
    // The switch leaves its pressed side without a handler; on a finished or failed bar, Talk is how to start again.
    if (problem || this.view.phase === "ended") modes.lastElementChild!.addEventListener("click", () => this.hd.talk?.());
    el.append(modes);
    if (key.startsWith("grid")) this.buildGrid(el);
    else this.buildNotice(el, problem);
    this.el?.replaceWith(el);
    if (!this.el) this.shell.root.append(el);
    this.el = el;
    if (hadFocus) el.querySelector<HTMLElement>(":scope > button:not([disabled])")?.focus({ preventScroll: true });
  }

  private endButton(label: string) {
    const b = h("button", { type: "button", class: "sk-vp-end", "aria-label": label, title: "End voice mode \u00b7 Esc", "data-sk": "voice-end" }, icon("x", 16));
    b.addEventListener("click", () => this.hd.end());
    return b;
  }

  private buildGrid(el: HTMLElement) {
    const cols = this.cols;
    if (this.hd.deafen) {
      this.deaf = h(
        "button",
        {
          type: "button",
          class: "lm-btn lm-btn--icon lm-btn--ghost sk-vp-mute",
          "aria-label": "Mute the Speak Kit voice",
          "aria-pressed": String(this.hd.deafened?.() ?? false),
          "data-sk": "voice-deafen",
        },
        icon("headphones", 16),
      );
      this.deaf.addEventListener("click", () => {
        const on = this.deaf?.getAttribute("aria-pressed") !== "true";
        this.deaf?.setAttribute("aria-pressed", String(on));
        this.deaf?.classList.toggle("is-muted", on);
        this.hd.deafen?.(on);
      });
    }
    el.classList.toggle("is-narrow", cols === COLS_NARROW);
    this.mute = h(
      "button",
      { type: "button", class: "lm-btn lm-btn--icon lm-btn--ghost sk-vp-mute", "aria-label": "Mute microphone", "aria-pressed": "false", "data-sk": "voice-mute" },
      icon("microphone", 16),
    );
    this.mute.addEventListener("click", () => this.hd.mute(!this.view.muted));
    this.dots = Array.from({ length: ROWS * cols }, () => h("i"));
    this.tones = this.dots.map(() => -1);
    const grid = h("div", { class: "sk-vp-grid", "aria-hidden": "true", "data-sk": "voice-grid", style: `--cols:${cols}` }, ...this.dots);
    el.append(...(this.deaf ? [this.mute, this.deaf] : [this.mute]), grid, this.endButton("End voice mode"));
    clearInterval(this.timer);
    this.timer = this.still.matches ? undefined : setInterval(() => this.step(), TICK_MS);
  }

  private buildNotice(el: HTMLElement, problem: VoiceProblem | undefined) {
    clearInterval(this.timer);
    this.timer = undefined;
    el.classList.add("sk-vp--notice");
    const v = this.view;
    const p = problem ? PROBLEMS[problem] : undefined;
    const act = (a: PillAction | "keep-going" | "talk-again") => () => this.hd.act(a);
    const tag = (b: HTMLButtonElement, sk: string) => ((b.dataset.sk = sk), b);
    if (p) el.append(h("span", { class: "sk-vp-alert" }, icon("alert-triangle", 16)));
    el.append(h("span", { class: "sk-vp-text", "data-sk": "voice-text" }));
    if (this.key === "ended:usage") el.append(h("span", { class: "sk-vp-usage", "data-sk": "voice-usage" }));
    if (p) el.append(tag(button({ variant: "primary", size: "sm", label: p.label, onClick: act(p.action) }), "voice-action"));
    else if (v.phase === "idle-warning")
      el.append(
        h(
          "div",
          { class: "sk-vp-ask" },
          h("span", {}, "No answer ends the conversation."),
          tag(button({ variant: "primary", size: "sm", label: "Keep going", onClick: act("keep-going") }), "voice-action"),
          tag(button({ variant: "secondary", size: "sm", label: "End", onClick: () => this.hd.end() }), "voice-end-ask"),
        ),
      );
    if (p || v.phase !== "ended") el.append(this.endButton("End voice mode"));
  }

  private patch(problem: VoiceProblem | undefined) {
    const v = this.view;
    const text = pillText(v, problem);
    const t = this.el?.querySelector<HTMLElement>("[data-sk=voice-text]");
    if (t && t.textContent !== text) t.textContent = text;
    const u = this.el?.querySelector<HTMLElement>("[data-sk=voice-usage]");
    if (u && u.textContent !== usageLine(v)) u.textContent = usageLine(v);
    const said = announcement(v, problem, this.key.startsWith("grid"));
    if (this.live.textContent !== said) this.live.textContent = said;
    if (this.el) this.el.dataset.phase = problem ? "problem" : v.phase;
    if (this.mute) {
      this.mute.setAttribute("aria-pressed", String(v.muted));
      this.mute.setAttribute("aria-label", v.muted ? "Unmute microphone" : "Mute microphone");
      this.mute.classList.toggle("is-muted", v.muted);
      this.mute.replaceChildren(icon(v.muted ? "microphone-off" : "microphone", 16));
    }
    this.draw();
  }

  private step() {
    this.tick++;
    this.draw();
  }

  private draw() {
    if (!this.dots.length || !this.key.startsWith("grid")) return;
    const still = this.still.matches;
    const tones = gridPattern({ phase: this.view.phase, muted: this.view.muted, level: dotLevel(this.view, still, this.lvl), tick: still ? 0 : this.tick, cols: this.cols });
    tones.forEach((t, i) => {
      if (this.tones[i] === t) return;
      this.tones[i] = t;
      this.dots[i]!.className = `t${t}`;
    });
  }
}
