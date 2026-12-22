import { h } from "@speakkit/ui/vanilla";

/** The Read | Talk switch at the start of the player and of the voice bar (styled in app/content/shell.css). */
export function modeSwitch(active: "read" | "talk", read: () => void, talk: () => void, sk: { read: string; talk: string }) {
  const seg = (mode: "read" | "talk", label: string, run: () => void, id: string) => {
    const b = h("button", { type: "button", "aria-pressed": String(active === mode), "data-sk": id }, label);
    if (active !== mode) b.addEventListener("click", run);
    return b;
  };
  return h("div", { class: "sk-mode", role: "group", "aria-label": "Mode" }, seg("read", "Read", read, sk.read), seg("talk", "Talk", talk, sk.talk));
}
