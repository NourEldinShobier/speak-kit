import css from "./pill.css?inline";

/**
 * Voice chat: talk to the page by voice. The pieces here are pure (grid patterns, the session state machine, error mapping, the page prompt,
 * the idle timer, the one-session rule), a link for each provider (links.ts), the in-page pill and card and the options section.
 * The keys of OpenAI and Google stay in the desktop app; this side holds at most a short-lived client secret. Area: extension.
 */
export { VoiceChatSection } from "./VoiceChatSection";
export { askConsent } from "./consent";
export { mayHaveChangedContent, pageChanged } from "./churn";
export { micProblem, type PillAction } from "./errors";
export { IdleTimer } from "./idle";
export { initialView, isLive, reduceVoice, type VoiceEvent } from "./machine";
export { MicLease } from "./lease";
export { voiceStatus } from "./mint";
export { MAX_PAGE_CHARS, buildInstructions, pageAddress } from "./page";
export { VoicePill } from "./pill";
export { LinkFailure, type PageText, type VoiceLink } from "./link-types";
export { openLink } from "./links";
export { OPENAI_BASE, type RealtimeEvent } from "./realtime";
export { SingleSession } from "./single";
export { SESSION_CAP_USD, Spend } from "./spend";
/** Stylesheet of the voice pill and the first-use card, injected into the Shadow DOM. */
export const VOICE_CSS: string = css;
