import { h } from "@speakkit/ui/vanilla";

/** The Read | Talk switch at the start of the player and of the voice bar (styled in app/content/shell.css). */
export function modeSwitch(active: "read" | "talk", on: { read: () => void; talk: () => void }, sk: { read: string; talk: string }) {
  const seg = (mode: "read" | "talk", label: string, id: string) => {
    const b = h("button", { type: "button", "aria-pressed": String(active === mode), "data-sk": id }, label);
    if (active !== mode) b.addEventListener("click", on[mode]);
    return b;
  };
  return h("div", { class: "sk-mode", role: "group", "aria-label": "Mode" }, seg("read", "Read", sk.read), seg("talk", "Talk", sk.talk));
}
