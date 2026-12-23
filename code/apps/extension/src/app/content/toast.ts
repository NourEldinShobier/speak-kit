import type { BgToContent, ContentToBg } from "@speakkit/protocol";
import type { ExtraToBg } from "../../shared/internal";
import type { Deferred } from "./lazy";
import type { Ui } from "./ui";

/** A toast the worker asked for; its button, if any, opens the side panel or the options. */
export function showToast(ui: Deferred<Ui>, msg: Extract<BgToContent, { t: "toast" }>, post: (msg: ContentToBg | ExtraToBg) => void) {
  const act = msg.action;
  ui.toast(msg.message, msg.kind ?? "ok", act ? { label: msg.actionLabel ?? "View queue", run: () => post({ t: act === "open-sidepanel" ? "open-sidepanel" : "open-options" }) } : undefined);
}
