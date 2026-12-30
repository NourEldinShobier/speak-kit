import type { PlayerStatus } from "@speakkit/protocol";
import type { IconName } from "@speakkit/ui";
import { avatar, button, h, icon, iconButton, progress } from "@speakkit/ui/vanilla";
import { errorText } from "../connection";
import { above } from "../../shared/placement";
import { speedLabel } from "../../shared/format";
import { modeSwitch } from "../../shared/mode-switch";
import type { Shell, UiHandlers, UiModel } from "../../shared/ui-types";
import { ACTIVE, dockSize, type DockSize, dockText, dockVisible, idleSubtitle, TOGGLE, WAKING_AFTER_MS } from "./dock-model";
import { dockMenu } from "./dock-menu";
import { speedPopover } from "./speed-popover";
import { voicePopover } from "../voices";

/**
 * The floating read-aloud pill: previous paragraph, a 40 px play/pause, next paragraph, "Paragraph n of N · x min left"
 * over a thin progress bar, speed pill, voice chip ("Heart · on device") and close. kit buttons, progress bar and popovers.
 */
export class Dock {
  el: HTMLElement | null = null;
  private extra: HTMLElement[] = [];
  private key = "";
  private dismissed: PlayerStatus | null = null;
  private details = false;
  private m: UiModel;
  private readonly shell: Shell;
  private readonly hd: UiHandlers;
  private parts: { text?: HTMLElement; sub?: HTMLElement; speed?: HTMLElement; voice?: HTMLElement; av?: HTMLElement; bar?: { set(): void } } = {};
  private waking = 0;
  private preparingSince = 0;
  private size: DockSize = "wide";
  private watch: ResizeObserver | null = null;

  constructor(shell: Shell, hd: UiHandlers, m: UiModel) {
    this.shell = shell;
    this.hd = hd;
    this.m = m;
  }

  visible(): boolean {
    return dockVisible(this.m, this.dismissed);
  }

  dismiss() {
    this.dismissed = this.m.status;
    this.details = false;
    this.key = "?";
    this.render(this.m);
    if (ACTIVE.includes(this.m.status)) this.hd.stop();
  }

  /** The user asked for the player again: forget that it was closed. The next render shows it. */
  reopen() {
    this.dismissed = null;
  }

  render(m: UiModel) {
    const prev = this.m;
    this.m = m;
    if (prev.status !== m.status && this.dismissed && this.dismissed !== m.status) this.dismissed = null;
    if (m.status === "preparing" && prev.status !== "preparing") this.preparingSince = performance.now();
    const visible = this.visible();
    this.size = dockSize(this.shell.width);
    const key = visible ? `${m.status}|${m.error?.code ?? ""}|${m.dark}|${this.details}|${this.size}|${m.voiceOpen}|${m.connecting}` : "";
    if (key !== this.key) {
      this.key = key;
      this.build(visible);
    }
    this.patch();
  }

  destroy() {
    clearTimeout(this.waking);
    this.watch?.disconnect();
    this.el?.remove();
    for (const e of this.extra) e.remove();
  }

  private clear() {
    if (this.shell.popover && this.el?.contains(this.shell.popover.anchor)) this.shell.closePopover();
    this.parts = {};
    this.el?.remove();
    for (const e of this.extra) e.remove();
    this.extra = [];
    this.el = null;
    clearTimeout(this.waking);
    this.watch?.disconnect();
    this.watch = null;
  }

  private moreButton() {
    const b = iconButton({ name: "dots-vertical", label: "More", size: 24, data: { sk: "dock-more" }, className: "sk-dock-more" });
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      this.shell.togglePopover({ kind: "menu", anchor: b, build: () => this.menu(), place: above(() => this.el) });
    });
    return b;
  }

  private menu(): HTMLElement {
    return dockMenu({
      m: this.m,
      fold: this.size === "compact" && this.m.status !== "idle" && this.m.status !== "error",
      shell: this.shell,
      hd: this.hd,
      voice: () => {
        const anchor = this.el?.querySelector<HTMLElement>("[data-sk=dock-more]") ?? this.el!;
        this.shell.togglePopover({ kind: "voice", anchor, build: () => this.voices(), place: above(() => this.el) });
      },
      details: () => {
        this.details = !this.details;
        this.build(this.visible());
        this.patch();
      },
      dismiss: () => this.dismiss(),
    });
  }

  private build(visible: boolean) {
    this.clear();
    if (!visible) return;
    const d = h("div", { class: "sk-dock", "data-sk": "dock", "data-state": this.m.status, "data-size": this.size, role: "region", "aria-label": "Speak Kit player" });
    this.el = d;
    // The shell width, not the viewport, picks the layout (wide / narrow / compact); a change rebuilds the row.
    if (typeof ResizeObserver !== "undefined") {
      this.watch = new ResizeObserver(() => {
        // The dock wraps or changes height on its own; the reader padding follows it.
        this.shell.root.style.setProperty("--sk-dock-h", `${d.offsetHeight}px`);
        if (dockSize(this.shell.width) !== this.size) this.render(this.m);
      });
      this.watch.observe(this.shell.root);
      this.watch.observe(d);
    }
    if (this.m.connecting) return this.buildConnecting(d);
    if (this.m.status === "error") return this.buildError(d);
    if (this.m.status === "idle") this.buildIdle(d);
    else this.buildReading(d);
  }

  private modes() {
    return modeSwitch("read", { read: () => {}, talk: () => this.hd.talk() }, { read: "dock-read", talk: "dock-talk" });
  }

  private buildConnecting(d: HTMLElement) {
    d.dataset.state = "connecting";
    d.setAttribute("role", "status");
    d.append(
      icon("loader-2", 24, "lm-spin sk-wait"),
      h("div", { class: "sk-col" }, h("span", { class: "sk-msg" }, "Connecting to Speak Kit"), h("span", { class: "sk-sub" }, "This takes a few seconds")),
    );
    this.shell.root.append(d);
  }

  private buildIdle(d: HTMLElement) {
    const sub = h("span", { class: "sk-sub" });
    this.parts.sub = sub;
    const play = iconButton({ name: "player-play", label: "Read this page", data: { sk: "dock-play" }, className: "lm-btn--primary sk-play" });
    play.classList.add("lm-btn--primary");
    play.addEventListener("click", () => this.hd.listen());
    play.addEventListener("pointerenter", () => this.hd.warm("dock"));
    const reader = iconButton({ name: "book", label: "Reader view", size: 24, data: { sk: "dock-reader" }, onClick: () => this.hd.openReader() });
    const close = iconButton({ name: "x", label: "Close", size: 24, data: { sk: "dock-close" }, onClick: () => this.hd.closeTab() });
    d.append(this.modes(), h("div", { class: "sk-col sk-idle" }, h("span", { class: "sk-msg" }, "Read this page"), sub), play, reader, this.moreButton(), close);
    this.shell.root.append(d);
  }

  /** The dock while preparing, playing, paused or finished. */
  private buildReading(d: HTMLElement) {
    const m = this.m;
    const view = TOGGLE[m.status as keyof typeof TOGGLE];
    const loading = m.status === "preparing";
    const done = m.status === "finished";
    const btn = (name: IconName, label: string, o: { sk: string; onClick: () => void; disabled?: boolean }) =>
      iconButton({ name, label, size: 24, data: { sk: o.sk }, disabled: o.disabled ?? false, onClick: o.onClick });
    const disabled = loading || done;
    const prev = btn("player-skip-back", "Previous paragraph", { sk: "dock-prev", onClick: () => this.hd.prevBlock(), disabled });
    const next = btn("player-skip-forward", "Next paragraph", { sk: "dock-next", onClick: () => this.hd.nextBlock(), disabled });
    const back = btn("rewind-backward-10", "Back 10 seconds", { sk: "dock-back10", onClick: () => this.hd.skip(-10_000), disabled });
    const fwd = btn("rewind-forward-10", "Forward 10 seconds", { sk: "dock-fwd10", onClick: () => this.hd.skip(10_000), disabled });
    const toggle = h(
      "button",
      { type: "button", class: "lm-btn lm-btn--primary lm-btn--icon sk-play", "aria-label": view.label, "data-sk": "dock-toggle", disabled: loading },
      icon(view.icon, 16, loading ? "lm-spin" : undefined),
    );
    toggle.addEventListener("click", () => (done ? this.hd.replay() : this.hd.toggle()));
    toggle.addEventListener("pointerenter", () => this.hd.warm("dock"));
    const text = h("span", { class: "sk-dock-text" });
    const bar = this.seekBar(!loading && !done);
    const mid = h("div", { class: "sk-dock-mid" }, text, bar.el);
    const stop = btn("player-stop", "Stop", { sk: "dock-stop", onClick: () => this.hd.stop() });
    const close = btn("x", "Close", { sk: "dock-close", onClick: () => this.hd.closeTab() });
    if (this.size === "compact") {
      const speed = this.speedButton();
      d.append(this.modes(), back, toggle, fwd, mid, speed, stop);
      this.parts = { text, speed, bar };
    } else {
      const { voice, av, label } = this.voiceChip();
      const speed = this.speedButton();
      d.append(this.modes(), prev, toggle, next, back, fwd, mid, speed, voice, stop);
      this.parts = { text, speed, voice: label, av, bar };
    }
    d.append(this.moreButton(), close);
    this.shell.root.append(d);
    // "Preparing" is quick when the model is loaded; after a moment it means the model is being woken up.
    if (loading) this.waking = window.setTimeout(() => this.patch(), WAKING_AFTER_MS);
  }

  private speedButton() {
    const speed = h("button", { type: "button", class: "lm-btn lm-btn--secondary lm-btn--sm sk-speed", "aria-label": `Speed ${speedLabel(this.m.speed)}`, "data-sk": "dock-speed" });
    speed.addEventListener("click", () =>
      this.shell.togglePopover({
        kind: "speed",
        anchor: speed,
        build: () => speedPopover({ speed: () => this.m.speed, onSet: (v) => this.hd.setSpeed(v) }),
        place: above(() => this.el),
      }),
    );
    return speed;
  }

  /** The voice chip: avatar, name and a chevron; `label` is the text that patch() updates. */
  private voiceChip() {
    const av = avatar(this.m.voiceName, 20, "accent");
    const label = h("span", { class: "sk-voice-txt" });
    const voice = h(
      "button",
      { type: "button", class: "lm-btn lm-btn--secondary lm-btn--sm sk-voicechip", "data-sk": "dock-voice" },
      h("span", { class: "sk-sr" }, "Voice: "),
      av,
      label,
      icon("chevron-down", 12),
    );
    av.setAttribute("aria-hidden", "true");
    voice.addEventListener("click", () => this.shell.togglePopover({ kind: "voice", anchor: voice, build: () => this.voices(), place: above(() => this.el) }));
    return { voice, av, label };
  }

  private voices() {
    return voicePopover({
      voices: () => this.hd.voices(),
      current: () => this.m.voice,
      onPick: (v) => this.hd.setVoice(v.id),
      onPreview: (id) => this.hd.previewVoice(id),
      alive: (el) => el.isConnected,
    });
  }

  private buildError(d: HTMLElement) {
    const m = this.m;
    const et = errorText(m.error?.code, m.error?.message);
    const ic = icon("alert-triangle", 18, "sk-err-ic");
    d.append(ic, h("div", { class: "sk-col" }, h("span", { class: "sk-msg sk-err-title" }, et.title), ...(et.sub ? [h("span", { class: "sk-sub" }, et.sub)] : [])));
    const act = (a: { label: string; sk: string; run: () => void; primary?: boolean }) => {
      const b = button({ variant: a.primary ? "primary" : "secondary", size: "sm", label: a.label, onClick: a.run });
      b.dataset.sk = a.sk;
      return b;
    };
    const open = et.actions.includes("open-app");
    if (open) d.append(act({ label: "Open app", sk: "dock-open-app", run: () => this.hd.openApp(), primary: true }));
    if (et.actions.includes("settings")) d.append(act({ label: "Settings", sk: "dock-settings", run: () => this.hd.openOptions(), primary: true }));
    if (et.actions.includes("retry") && !open) {
      const unreadable = m.error?.code === "page-unreadable";
      d.append(act({ label: unreadable ? "Try again" : "Retry", sk: "dock-retry", run: () => this.hd.retry(), primary: !unreadable }));
    }
    d.append(this.moreButton());
    this.shell.root.append(d);
    if (this.details) this.showDetails();
  }

  private showDetails() {
    const { error } = this.m;
    const t = h("div", { class: "sk-dtext", "data-sk": "dock-details-text" }, `${error?.code ?? "error"}: ${error?.message ?? "No further detail was reported."}`);
    this.shell.root.append(t);
    this.extra.push(t);
  }

  /** Thin progress bar (kit progress) with click and drag to seek. */
  private seekBar(enabled: boolean) {
    const pr = progress(0, { thin: true, block: true, label: "Progress" });
    const el = h("div", { class: "sk-seek", "data-sk": "seek" }, pr.el);
    let drag: number | null = null;
    const frac = () => (this.m.totalMs > 0 ? Math.min(1, Math.max(0, this.m.elapsedMs / this.m.totalMs)) : 0);
    const set = () => pr.set((drag ?? (this.m.status === "finished" ? 1 : frac())) * 100);
    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    if (enabled) {
      el.classList.add("is-seekable");
      el.addEventListener("pointerdown", (e) => {
        drag = at(e);
        el.setPointerCapture(e.pointerId);
        set();
      });
      el.addEventListener("pointermove", (e) => {
        if (drag !== null) {
          drag = at(e);
          set();
        }
      });
      el.addEventListener("pointerup", (e) => {
        if (drag !== null) {
          const f = at(e);
          drag = null;
          this.hd.seekFrac(f);
          set();
        }
      });
      el.addEventListener("pointercancel", () => {
        drag = null;
        set();
      });
    }
    return { el, set };
  }

  /** Per-state texts, called on every model update. */
  patch() {
    const m = this.m;
    if (!this.el) return;
    const p = this.parts;
    if (p.sub) p.sub.textContent = idleSubtitle(m);
    if (p.text) p.text.textContent = dockText(m, m.status === "preparing" && performance.now() - this.preparingSince > WAKING_AFTER_MS);
    if (p.speed) {
      p.speed.textContent = speedLabel(m.speed);
      p.speed.setAttribute("aria-label", `Speed ${speedLabel(m.speed)}`);
    }
    if (p.voice) p.voice.textContent = p.voice.title = `${m.voiceName || "Voice"} · on device`;
    if (p.av) p.av.textContent = (m.voiceName || "V").slice(0, 1).toUpperCase();
    p.bar?.set();
  }
}
