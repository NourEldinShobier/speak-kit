import type { VoiceChatProvider } from "@speakkit/protocol";
import { AppLink } from "./app-link";
import { geminiDialect } from "./gemini-link";
import type { LinkDeps, LinkHooks, VoiceLink } from "./link-types";
import { liveDialect } from "./live-link";
import { RealtimeLink } from "./realtime";

/** A connection with the provider the person chose; nothing here ever picks another one. */
export function openLink(provider: VoiceChatProvider, hooks: LinkHooks, deps: LinkDeps): VoiceLink {
  switch (provider) {
    case "openai-realtime":
    case "openai-realtime-mini":
      return new RealtimeLink(provider, hooks, deps);
    case "openai-live":
      return new AppLink({ provider, speak: liveDialect }, hooks, deps);
    case "gemini-live":
      return new AppLink({ provider, speak: geminiDialect }, hooks, deps);
  }
}
