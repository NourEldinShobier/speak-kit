import type { Dialect, DialectContext } from "./app-link";
import { geminiCost, type GeminiUsage } from "./cost";
import { searchPage } from "./search-tool";

interface GeminiEvent extends GeminiUsage {
  event_type?: string;
  transcript_id?: string;
  source?: string;
  status?: string;
  call_id?: string;
  name?: string;
  arguments?: { query?: unknown };
}

/**
 * The events of Google's Live Interactions API on the data channel of a WebRTC session. An error is read by its presence only: Google documents no list of codes,
 * and its message is never shown. https://aistudio.google.com/docs/live-api/live-interactions.md, read in December 2026.
 */
export function geminiDialect(c: DialectContext): Dialect {
  let usd = 0;
  /** who speaks in each open transcript: only the start event says so */
  const speakers = new Map<string | undefined, string | undefined>();
  const heard = (e: GeminiEvent) => speakers.get(e.transcript_id) === "user" && c.activity.heard();
  const on: Record<string, (e: GeminiEvent) => unknown> = {
    "interaction.connected": () => c.ready(),
    "output.transcript.start": (e) => {
      speakers.set(e.transcript_id, e.source);
      heard(e);
    },
    "output.transcript.delta": heard,
    "output.transcript.stop": (e) => speakers.delete(e.transcript_id),
    "output.interrupted": () => c.activity.heard(),
    "interaction.status_update": (e) => {
      if (e.status === "idle") c.done();
      else if (e.status === "failed") c.problem("unavailable");
    },
    function_call: (e) => {
      const { passages } = searchPage(c.index, e.name, e.arguments?.query);
      c.send({ event_type: "function_result", call_id: e.call_id, name: e.name, is_error: false, result: { passages } });
    },
    usage_update: (e) => c.cost((usd += geminiCost(e))), // the event carries what this turn added
    "interaction.requires_reconnection": () => c.lost(),
    error: () => c.problem("unavailable"),
  };
  return {
    label: "events",
    goodbye: { say: { event_type: "interaction.cancel" }, ends: (e) => /^interaction\.(?:cancelled|completed)$/.test((e as GeminiEvent).event_type ?? "") },
    event: (e) => on[(e as GeminiEvent).event_type ?? ""]?.(e as GeminiEvent),
  };
}
