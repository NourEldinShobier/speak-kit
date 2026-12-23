import type { RealtimeEvent } from "../../features/voicechat";

// Tests aim the connection at a fake server and simulate a blocked microphone; the values live in this extension origin's own storage, out of reach of pages.
export const testValue = (key: string) => {
  try {
    return __TEST__ ? localStorage.getItem(`speakkit.voice.${key}`) : null;
  } catch {
    return null;
  }
};

/** Tests: "missing" is a computer without a microphone, any other value a refusal. */
export const simulatedMicError = () => {
  const v = testValue("mic");
  if (!v) return null;
  return v === "missing" ? "NotFoundError" : "NotAllowedError";
};

/** Test builds keep what the model said, what it billed, what was sent to it and what went wrong, for the live check. */
export class Trace {
  events: string[] = [];
  transcript = "";
  errors: string[] = [];
  outPeak = 0;
  usage: unknown[] = [];
  sent: string[] = [];

  received(event: object) {
    const e = event as RealtimeEvent & { event_type?: string };
    this.events.push(e.type ?? e.event_type ?? "");
    if (e.type === "response.output_audio_transcript.done") this.transcript += `${e.transcript ?? ""} `;
    if (e.type === "error") this.errors.push(String(e.error?.code ?? e.error?.type));
    if (e.type === "response.done") this.usage.push(e.response?.usage);
    if (e.event_type === "usage_update" || e.type === "session.usage.updated") this.usage.push(e);
  }

  sending(e: object) {
    const { type, event_type } = e as { type?: string; event_type?: string };
    this.sent.push(type ?? event_type ?? "");
  }
}

interface TestedSession {
  view: unknown;
  trace: Trace;
  beats: number;
  unplug(): void;
  micLive(): number;
  bytesSent(): Promise<number>;
}
/** Test hook: what the tests may ask about the conversation; `last` is also the one that just ended. */
export function exposeVoice(o: { current(): TestedSession | undefined; last(): TestedSession | undefined; tab(): number | undefined }) {
  Object.defineProperty(window, "__speakkitVoice", {
    value: {
      active: () => !!o.current(),
      tab: o.tab,
      view: () => o.current()?.view,
      unplug: () => void setTimeout(() => o.current()?.unplug(), 50), // the document closes, so the call must return first
      trace: () => o.last()?.trace,
      micLive: () => o.current()?.micLive() ?? 0,
      beats: () => o.last()?.beats ?? 0,
      bytesSent: () => o.current()?.bytesSent() ?? 0,
    },
  });
}
