import type { Dialect, DialectContext } from "./app-link";
import { LIVE_BACKEND_UNKNOWN_USD, liveBackendCost, liveCost, type ResponsesUsage } from "./cost";
import { accountProblem, eventProblem, openAiCode } from "./errors";
import { parseQuery, searchPage } from "./search-tool";

/** The bill grows in silence too, so it is reported on a clock and not only when something happens. */
const REPORT_MS = 5000;

interface LiveEvent {
  type?: string;
  reason?: string;
  usage?: { seconds?: number };
  delegation_id?: string;
  event?: { type?: string; item?: { type?: string; name?: string; call_id?: string; arguments?: string }; response?: { usage?: ResponsesUsage } };
}

/** The calls of the backend model: searches are answered here, and each finished response is added to the bill. */
function backendEvents(c: DialectContext, bill: (usd: number) => void) {
  let seq = 0;
  /** delegations with search answers the backend has not been told to go on from */
  const answered = new Set<string>();
  return (e: LiveEvent) => {
    const { type, item, response } = e.event ?? {};
    const delegation = e.delegation_id ?? "";
    if (type === "response.output_item.done" && item?.type === "function_call" && item.call_id) {
      const { text } = searchPage(c.index, item.name, parseQuery(item.arguments));
      c.send({ type: "response.item.create", event_id: `sk_${++seq}`, item: { type: "function_call_output", call_id: item.call_id, output: text } });
      answered.add(delegation);
    } else if (type === "response.completed") {
      bill(response?.usage ? liveBackendCost(response.usage) : LIVE_BACKEND_UNKNOWN_USD);
      if (answered.delete(delegation)) c.send({ type: "response.create", event_id: `sk_${++seq}` }); // every call of the response has its answer now
    }
  };
}

/**
 * The events of GPT-Live on the data channel. It hands searches to a backend model; the calls of that model arrive nested in response.event.
 * developers.openai.com/api/docs/guides/live-conversations.md and live-delegation.md, read in December 2026.
 */
export function liveDialect(c: DialectContext): Dialect {
  let startedAt: number | undefined;
  let reported = 0;
  let backend = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const report = () => c.cost(liveCost(Math.max(reported, startedAt === undefined ? 0 : (Date.now() - startedAt) / 1000)) + backend);
  const seconds = (e: LiveEvent) => {
    reported = Math.max(reported, Number(e.usage?.seconds) || 0);
    report();
  };
  const nested = backendEvents(c, (usd) => {
    backend += usd;
    report();
  });

  const on: Record<string, (e: LiveEvent) => void> = {
    "session.started": () => {
      startedAt ??= Date.now();
      timer ??= setInterval(report, REPORT_MS);
      c.ready();
    },
    "session.input_transcript.delta": () => c.activity.heard(),
    "session.usage.updated": seconds,
    "session.closed": (e) => {
      seconds(e);
      if (e.reason === "content") c.problem("unavailable");
      else c.lost();
    },
    "response.event": nested,
    error: (e) => {
      const noSearch = openAiCode(e) === "responses_validation_failed";
      if (noSearch && !c.index) return; // the backend is broken, but this page needs no search
      // In an open session an error can be one refused command or one answer cut short; session.closed says when the session is over.
      const p = startedAt === undefined || noSearch ? eventProblem(e) : accountProblem(e);
      if (p) c.problem(p);
    },
  };
  return {
    label: "oai-events",
    goodbye: { say: { type: "session.close" }, ends: (e) => (e as LiveEvent).type === "session.closed" },
    event: (e) => on[(e as LiveEvent).type ?? ""]?.(e as LiveEvent),
    opening: report, // creating the session is billed even if its answer never arrives
    refused: () => c.cost(0),
    close: () => {
      clearInterval(timer);
      if (startedAt !== undefined) report();
    },
  };
}
