import {
  VOICE_CHAT_PROVIDER_INFO,
  VOICE_PORT,
  type ContentToBg,
  type VoiceChatProvider,
  type VoiceChatStatus,
  type VoiceDown,
  type VoicePage,
  type VoiceProblem,
  type VoiceView,
} from "@speakkit/protocol";
import { VOICE_CSS, VoicePill, askConsent, mayHaveChangedContent, pageChanged, type PillAction } from "../../features/voicechat";
import type { ExtraToBg } from "../../shared/internal";
import type { VoiceUp } from "../../shared/schemas";
import { giveVoiceConsent, voiceConsents } from "../../shared/voice-consent";
import { ShadowShell } from "./shell";
import shellCss from "./shell.css?inline";

/** Entry of content-voice.js: the voice pill, the first-use card and the port to the worker. Loaded when the user first asks to talk. */
export interface VoiceDeps {
  /** the page as text, with the selection, at this moment */
  page(): VoicePage;
  /** a conversation opened or closed (the launcher button follows) */
  onOpen(open: boolean): void;
  /** the voice bar appeared or went away: the player gives it its place */
  onBar(up: boolean): void;
  /** the Read side of the switch */
  onRead(): void;
  post(msg: ContentToBg | ExtraToBg): void;
  openReader(): void;
}

/** Where a user adds credit to an OpenAI account; opened in their browser. */
const BILLING_URL = "https://platform.openai.com/settings/organization/billing/overview";
/** How long the page waits to hear which provider is chosen; the app answers in milliseconds when it runs. */
const ASK_MS = 6000;
/** An answer that takes longer than this shows the bar as "connecting" meanwhile. */
const SLOW_MS = 400;
const HINT = "Just talk. Click the mic to mute.";
const RECONNECTED = "Reconnected. The model lost what was said before.";
const HINT_MS = 5000;
/** How soon after a content change the page is measured again (at most once per period, so a ticking page costs little). */
const CHURN_MS = 1500;

/** The provider chosen in the app, or undefined when the app did not say, or named one this version does not know. An app from before the choice means OpenAI's. */
async function chosenProvider(cancel: AbortSignal): Promise<VoiceChatProvider | undefined> {
  const send = (msg: ExtraToBg) => chrome.runtime.sendMessage(msg) as Promise<Partial<VoiceChatStatus> | undefined>;
  const ask = async () => {
    const s = await send({ t: "voice-provider" });
    if (typeof s?.hasKey === "boolean") return s;
    await send({ t: "get-health", force: true }); // finds an app that moved to another port, and pairs when this is the first use
    return send({ t: "voice-provider" });
  };
  const gaveUp = new Promise<undefined>((r) => {
    setTimeout(() => r(undefined), ASK_MS);
    cancel.addEventListener("abort", () => r(undefined));
  });
  const s = await Promise.race([ask(), gaveUp]);
  if (typeof s?.hasKey !== "boolean") return undefined;
  const provider = s.provider ?? "openai-realtime";
  return Object.hasOwn(VOICE_CHAT_PROVIDER_INFO, provider) ? provider : undefined;
}

export class Voice {
  private shell: ShadowShell | null = null;
  private pill: VoicePill | null = null;
  private port: chrome.runtime.Port | null = null;
  /** Speak Kit's own voice is muted (the headphones button); the mic stays live. */
  private deaf = false;
  private view: VoiceView = { phase: "connecting", muted: false };
  private notice: VoiceProblem | undefined;
  private starting = false;
  /** what the open conversation was started with */
  private provider: VoiceChatProvider | undefined;
  private consent: AbortController | null = null;
  private watch: MutationObserver | null = null;
  private baseline = 0;
  private startedAt = 0;
  private churnTimer: ReturnType<typeof setTimeout> | undefined;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly d: VoiceDeps;
  constructor(d: VoiceDeps) {
    this.d = d;
  }

  /** A conversation is open or opening (not "ended"). */
  get open() {
    return !!this.port;
  }

  toggle() {
    if (this.open || this.starting) this.end();
    else void this.start();
  }

  async start() {
    if (this.open || this.starting) return;
    this.starting = true;
    let slow: ReturnType<typeof setTimeout> | undefined;
    try {
      this.dismiss();
      const asking = (this.consent = new AbortController()); // ending the conversation before it opened, or while the card is open, declines it
      slow = setTimeout(() => !asking.signal.aborted && this.bar(), SLOW_MS);
      const [provider, given] = await Promise.all([chosenProvider(asking.signal), voiceConsents()]);
      clearTimeout(slow);
      if (asking.signal.aborted) return;
      const info = provider && VOICE_CHAT_PROVIDER_INFO[provider];
      const first = !!info && !given.includes(info.company);
      if (first) {
        this.dropBar();
        const agreed = await askConsent(this.ensureShell(), info, asking.signal);
        if (!agreed) return void this.dismiss();
        void giveVoiceConsent(info.company);
      }
      this.consent = null;
      this.provider = provider; // unknown: the conversation does not open, and the bar says why
      this.connect(first);
    } catch {
      this.dismiss(); // the extension was reloaded under this page
    } finally {
      clearTimeout(slow);
      this.starting = false;
    }
  }

  private ensureShell() {
    if (!this.shell) {
      this.shell = new ShadowShell([shellCss, VOICE_CSS]);
      this.shell.setResizeHandler(() => this.show());
    }
    return this.shell;
  }

  /** The bar, connecting. */
  private bar() {
    this.view = { phase: "connecting", muted: false };
    this.notice = undefined;
    this.pill ??= new VoicePill(this.ensureShell(), {
      mute: (on) => this.mute(on),
      deafen: (on) => this.deafen(on),
      deafened: () => this.deaf,
      end: () => this.end(),
      read: () => this.read(),
      talk: () => void this.start(),
      act: (a) => this.act(a),
    });
    this.show();
    this.d.onBar(true);
  }

  private dropBar() {
    if (!this.pill) return;
    this.pill.destroy();
    this.pill = null;
    this.d.onBar(false);
  }

  private connect(first: boolean) {
    const page = this.d.page();
    const port = chrome.runtime.connect({ name: VOICE_PORT });
    this.port = port;
    port.onMessage.addListener((m: VoiceDown) => this.onDown(m));
    port.onDisconnect.addListener(() => {
      if (this.port === port) this.finished({ phase: "ended", muted: this.view.muted });
    });
    this.deaf = false;
    this.startedAt = Date.now();
    this.bar();
    if (first) this.hint(HINT);
    this.send({ t: "start", page, ...(this.provider ? { provider: this.provider } : {}) });
    this.d.onOpen(true);
    this.baseline = page.text.length;
    this.watch = new MutationObserver((records) => this.onMutations(records));
    if (document.body) this.watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  private onDown(m: VoiceDown) {
    if (m.t === "level") return this.pill?.level(m.v);
    const reconnected = this.view.phase === "reconnecting" && m.view.phase === "idle";
    this.view = m.view;
    if (m.view.phase === "listening") this.pill?.hideHint();
    else if (reconnected) this.hint(RECONNECTED);
    if (m.view.phase === "ended") this.finished(m.view);
    else this.show();
  }

  private show() {
    this.pill?.render(this.view, this.notice);
  }

  /** The conversation is over (ended by the user, the session or the page): the pill stays as "Conversation ended" or the problem. */
  private finished(view: VoiceView) {
    const usage = view.usage ?? this.view.usage; // an ending from this side (the End button, a lost port) has not heard the final cost yet
    this.view = usage && !view.problem ? { ...view, usage: { ...usage, seconds: Math.round((Date.now() - this.startedAt) / 1000) } } : view;
    this.stopWatching();
    const port = this.port;
    this.port = null;
    port?.disconnect();
    this.pill?.hideHint();
    this.d.onOpen(false);
    this.notice = undefined;
    this.show();
  }

  private send(m: VoiceUp) {
    try {
      this.port?.postMessage(m);
    } catch {
      /* the port closed: onDisconnect ends the conversation */
    }
  }

  private deafen(on: boolean) {
    this.deaf = on;
    this.send({ t: "deafen", on });
  }

  private mute(on: boolean) {
    this.send({ t: "mute", on });
    this.view = { ...this.view, muted: on, phase: on && this.view.phase === "listening" ? "idle" : this.view.phase };
    this.show();
  }

  /** The end button: ends an open conversation; on a finished pill it removes it. */
  end() {
    if (this.port) {
      this.send({ t: "end" });
      this.finished({ phase: "ended", muted: this.view.muted });
    } else this.dismiss();
  }

  private read() {
    if (this.port) this.end();
    this.dismiss();
    this.d.onRead();
  }

  /** The page moved on (another address in a single-page app): the conversation is about the old one until Update. */
  pageMoved() {
    if (this.port) this.setNotice();
  }

  private hint(text: string) {
    clearTimeout(this.hintTimer);
    this.pill?.showHint(text);
    this.hintTimer = setTimeout(() => this.pill?.hideHint(), HINT_MS);
  }

  /** Content changed (not a script, a style or a ticking clock): measure the main text once, soon, and compare it with what the conversation started with. */
  private onMutations(records: MutationRecord[]) {
    if (this.notice || this.churnTimer || !mayHaveChangedContent(records)) return;
    this.churnTimer = setTimeout(() => {
      this.churnTimer = undefined;
      if (this.port && pageChanged(this.baseline, this.d.page().text.length)) this.setNotice();
    }, CHURN_MS);
  }

  private setNotice() {
    if (this.notice || this.view.problem) return;
    this.notice = "page-changed";
    this.show();
  }

  private stopWatching() {
    this.watch?.disconnect();
    this.watch = null;
    clearTimeout(this.churnTimer);
    this.churnTimer = undefined;
  }

  private act(a: PillAction | "keep-going" | "talk-again") {
    const post = (m: ContentToBg | ExtraToBg) => this.d.post(m);
    if (a === "keep-going") return this.send({ t: "keep-going" });
    if (a === "update") {
      const page = this.d.page();
      this.send({ t: "update", page });
      this.baseline = page.text.length;
      this.notice = undefined;
      return this.show();
    }
    if (a === "retry" || a === "use-selection" || a === "talk-again") {
      this.dismiss();
      return void this.start();
    }
    // Google's billing page depends on the key's project, so the app is the place to start there
    if (a === "manage-plan" && this.provider !== "gemini-live") window.open(BILLING_URL, "_blank", "noopener");
    else if (a === "allow-mic") post({ t: "open-options", section: "voicechat" });
    else if (a === "settings") post({ t: "open-options" });
    else if (a === "reader") this.d.openReader();
    else post({ t: "open-app" }); // set-up, check-key, open-app: the key lives in the app
    if (!this.port) this.dismiss();
  }

  /** Removes the pill, the card and the shell. */
  dismiss() {
    this.consent?.abort();
    this.consent = null;
    clearTimeout(this.hintTimer);
    this.stopWatching();
    this.shell?.destroy();
    this.shell = null;
    this.dropBar();
  }

  /** The page is going away or the extension was reloaded: close the port and remove everything. */
  destroy() {
    const port = this.port;
    this.port = null;
    port?.disconnect();
    this.dismiss();
    this.d.onOpen(false);
  }
}

export const createVoice = (d: VoiceDeps) => new Voice(d);
