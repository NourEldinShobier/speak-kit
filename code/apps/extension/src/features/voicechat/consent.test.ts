import { VOICE_CHAT_PROVIDER_INFO } from "@speakkit/protocol";
import { beforeEach, describe, expect, test } from "vite-plus/test";
import type { Shell } from "../../shared/ui-types";
import { installDom } from "../../testing/dom";
import { askConsent } from "./consent";

let root: HTMLElement;
let shell: Shell;
beforeEach(() => {
  installDom();
  root = document.createElement("div");
  document.body.append(root);
  shell = { host: root, root, width: 1280, height: 720, popover: null, togglePopover: () => {}, closePopover: () => {}, placeHostAfter: () => {} };
});

const OPENAI = VOICE_CHAT_PROVIDER_INFO["openai-realtime"];
const escape = () => document.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" })); // linkedom's KeyboardEvent ignores `key`
const card = () => root.querySelector("[data-sk=voice-consent]");

describe("askConsent", () => {
  test("says what is sent: the voice, the page text and address, billing to the user's account", async () => {
    const ask = askConsent(shell, OPENAI, new AbortController().signal);
    const text = card()?.textContent ?? "";
    expect(text).toContain("Your voice and the page text go to OpenAI. You need an OpenAI API key");
    expect(text).toContain("page address");
    expect(text).toContain("If the connection drops, the page text is sent again");
    expect(text).toContain("OpenAI bills you");
    expect(text).toContain("Talk about this page with OpenAI");
    expect(text).not.toContain("Google");
    (root.querySelector("[data-sk=voice-consent-start]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(await ask).toBe(true);
    expect(card()).toBeNull();
  });

  test("names Google, its key and what its free plan does", () => {
    void askConsent(shell, VOICE_CHAT_PROVIDER_INFO["gemini-live"], new AbortController().signal);
    const text = card()?.textContent ?? "";
    expect(text).toContain("Talk about this page with Google");
    expect(text).toContain("go to Google. You need a Google API key");
    expect(text).toContain("unless your key is on its free plan");
    expect(text).toContain("people may read them");
    expect(text).not.toContain("OpenAI");
  });

  test("an abort (the conversation was toggled or ended while the card is open) settles it as declined and removes the card", async () => {
    const abort = new AbortController();
    const ask = askConsent(shell, OPENAI, abort.signal);
    expect(card()).not.toBeNull();
    abort.abort();
    expect(await ask).toBe(false);
    expect(card()).toBeNull();
    abort.abort(); // a second abort does nothing
  });

  test("Escape declines and stops listening: a later Escape is not swallowed", async () => {
    const ask = askConsent(shell, OPENAI, new AbortController().signal);
    escape();
    expect(await ask).toBe(false);
    let seen = false;
    document.addEventListener("keydown", () => (seen = true), true);
    escape();
    expect(seen).toBe(true);
  });

  test("a signal that is already aborted never shows the card", async () => {
    const abort = new AbortController();
    abort.abort();
    expect(await askConsent(shell, OPENAI, abort.signal)).toBe(false);
    expect(card()).toBeNull();
  });
});
