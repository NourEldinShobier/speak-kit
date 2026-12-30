import { button, h, iconButton, tooltip } from "@speakkit/ui/vanilla";
import { speedPopover } from "../player";
import { voicePopover } from "../voices";
import type { Surface } from "./types";
import { speedLabel } from "../../shared/format";
import { shortcutLabel } from "../../shared/links";

/** A popover sits above its button, its right edges in line, kept inside the window. */
const placeAbove = (el: HTMLElement, a: DOMRect, sh: { width: number }) => {
  el.style.left = `${Math.min(Math.max(8, a.right - el.offsetWidth), sh.width - el.offsetWidth - 8)}px`;
  el.style.top = `${Math.max(8, a.top - el.offsetHeight - 10)}px`;
};

/** The selection bubble: Listen, voice and speed, copy. */
export class SelectionBubble {
  private el: HTMLElement | null = null;
  private readonly s: Surface;
  private readonly onCopied: () => void;

  constructor(s: Surface, onCopied: () => void) {
    this.s = s;
    this.onCopied = onCopied;
  }

  get visible() {
    return !!this.el;
  }

  show(r: DOMRect) {
    if (!this.s.model().showBubble) return;
    if (!this.el) this.build();
    this.place(this.el!, r);
  }

  private listenButton() {
    const { hd } = this.s;
    const listen = button({
      variant: "primary",
      size: "sm",
      iconLeft: "player-play",
      label: "Listen",
      ariaLabel: "Listen to selection",
      onClick: () => {
        this.hide();
        hd.readSelection();
      },
    });
    listen.dataset.sk = "bubble-listen";
    listen.classList.add("sk-listen");
    listen.addEventListener("pointerenter", () => hd.warm("selection"));
    return listen;
  }

  private speedButton() {
    const { shell, hd } = this.s;
    const chip = () => speedLabel(this.s.model().speed);
    const set = button({
      variant: "ghost",
      size: "sm",
      iconRight: "chevron-down",
      label: chip(),
      ariaLabel: `Speed ${chip()}`,
      onClick: () => {
        if (!this.el) return;
        shell.togglePopover({
          kind: "speed",
          anchor: set,
          build: () =>
            speedPopover({
              speed: () => this.s.model().speed,
              onSet: (v) => {
                hd.setSpeed(v);
                const text = [...set.childNodes].find((n) => /\d/.test(n.textContent ?? ""));
                if (text) text.textContent = speedLabel(v);
                set.setAttribute("aria-label", `Speed ${speedLabel(v)}`);
              },
            }),
          place: placeAbove,
        });
      },
    });
    set.dataset.sk = "bubble-settings";
    return set;
  }

  private voiceButton() {
    const { shell, hd } = this.s;
    const voice = button({
      variant: "ghost",
      size: "sm",
      iconRight: "chevron-down",
      label: this.s.model().voiceName || "Voice",
      ariaLabel: `Voice ${this.s.model().voiceName || ""}`.trim(),
      onClick: () =>
        shell.togglePopover({
          kind: "voice",
          anchor: voice,
          build: () =>
            voicePopover({
              voices: () => hd.voices(),
              current: () => this.s.model().voice,
              onPick: (v) => {
                hd.setVoice(v.id);
                const text = [...voice.childNodes].find((n) => n.nodeType === 3 || n.textContent);
                if (text) text.textContent = v.name;
                voice.setAttribute("aria-label", `Voice ${v.name}`);
              },
              onPreview: (id) => hd.previewVoice(id),
              alive: (el) => el.isConnected,
            }),
          place: placeAbove,
        }),
    });
    voice.dataset.sk = "bubble-voice";
    return voice;
  }

  private build() {
    const { shell, hd } = this.s;
    const listen = this.listenButton();
    const set = this.speedButton();
    const voice = this.voiceButton();
    const copy = iconButton({
      name: "copy",
      label: "Copy selection",
      size: 24,
      data: { sk: "bubble-copy" },
      onClick: () => {
        hd.copySelection();
        this.onCopied();
        this.hide();
      },
    });
    this.el = h("div", { class: "sk-bubble", "data-sk": "bubble" }, tooltip(listen, "Listen to selection", shortcutLabel("Ctrl+Shift+S")), voice, set, copy);
    this.el.addEventListener("mousedown", (e) => e.preventDefault()); // keep the page selection
    shell.root.append(this.el);
    // the first sign of intent: have the model ready by the time Listen is pressed
    hd.warm("selection");
  }

  private place(b: HTMLElement, r: DOMRect) {
    const { shell } = this.s;
    const bw = b.offsetWidth || 172;
    let top = r.top - 8 - (b.offsetHeight || 32);
    if (top < 8) top = Math.min(r.bottom + 8, shell.height - 40);
    b.style.top = `${top}px`;
    b.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), shell.width - bw - 8)}px`;
  }

  hide() {
    if (!this.el) return;
    this.s.shell.closePopover("speed");
    this.el.remove();
    this.el = null;
  }
}
