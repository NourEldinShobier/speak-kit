import type { VoiceChatCompany } from "@speakkit/protocol";
import { button, h, icon } from "@speakkit/ui/vanilla";
import type { Shell } from "../../shared/ui-types";

type Point = [icon: "user" | "link" | "wallet" | "info-circle" | "shield-check" | "circle-check", text: string];

const BILL: Record<VoiceChatCompany, string> = {
  openai: "OpenAI bills you. The page text can count again with every answer.",
  google: "Google bills you, unless your key is on its free plan. The page text can count again with every answer.",
};
const points = (company: VoiceChatCompany, name: string): Point[] => [
  ["user", `Your voice and the page text go to ${name}. You need ${company === "openai" ? "an" : "a"} ${name} API key, which you add in the Speak Kit app.`],
  ["link", "The page address is sent too, without the part after the question mark. If the connection drops, the page text is sent again."],
  ["wallet", BILL[company]],
  ...(company === "google" ? [["info-circle", "On Google's free plan, Google may use what you say and the page text to improve its products, and people may read them."] as Point] : []),
  ["shield-check", "Speak Kit has no server and stores nothing."],
  ["circle-check", "You can end the conversation any time."],
];

/** The first-use card of a company (`name` as people know it): what leaves the computer and where it goes. Resolves true on "Start talking", false on "Not now", Escape, the close button or when `cancel` aborts. */
export function askConsent(shell: Shell, { company, companyName: name }: { company: VoiceChatCompany; companyName: string }, cancel: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      card.remove();
      document.removeEventListener("keydown", onKey, true);
      cancel.removeEventListener("abort", onAbort);
      resolve(ok);
    };
    const onAbort = () => done(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      done(false);
    };
    const close = h("button", { type: "button", class: "lm-btn lm-btn--icon lm-btn--ghost lm-btn--sm sk-vc-x", "aria-label": "Close" }, icon("x", 14));
    close.addEventListener("click", () => done(false));
    const start = button({ variant: "primary", label: "Start talking", onClick: () => done(true) });
    start.dataset.sk = "voice-consent-start";
    const later = button({ variant: "secondary", label: "Not now", onClick: () => done(false) });
    later.dataset.sk = "voice-consent-later";
    const card = h(
      "div",
      { class: "lm-popover sk-vc-card", role: "dialog", "aria-labelledby": "sk-vc-title", "data-sk": "voice-consent" },
      h(
        "div",
        { class: "sk-vc-head" },
        h("div", {}, h("div", { class: "sk-vc-title", id: "sk-vc-title" }, `Talk about this page with ${name}`), h("div", { class: "sk-vc-sub" }, "Ask out loud, hear the answer.")),
        close,
      ),
      ...points(company, name).map(([i, t]) => h("div", { class: "sk-vc-row" }, icon(i, 16), h("span", {}, t))),
      h("div", { class: "sk-vc-foot" }, later, start),
    );
    document.addEventListener("keydown", onKey, true);
    if (cancel.aborted) return done(false);
    cancel.addEventListener("abort", onAbort);
    shell.root.append(card);
    start.focus({ preventScroll: true });
  });
}
