import { VOICE_SEARCH_TOOL } from "@speakkit/protocol";
import type { PageIndex } from "./search";

interface Output {
  type?: string;
  name?: string;
  id?: string;
  call_id?: string;
  arguments?: string;
}
/** A response.done: the function calls are in `response.output`. */
export interface ToolEvent {
  response?: { output?: Output[] };
}

const NOT_FOUND = "No passage of the page matches. Tell the user you could not find that on the page.";

/** The query of a call whose arguments are JSON text; malformed ones find nothing. */
export function parseQuery(args: string | undefined): unknown {
  try {
    return (JSON.parse(args ?? "{}") as { query?: unknown } | null)?.query;
  } catch {
    return undefined;
  }
}

/** The answer to a tool call, as passages and as text for the model. The page search is the only tool; any other name gets an empty answer. */
export function searchPage(index: PageIndex | undefined, tool: string | undefined, query: unknown): { passages: string[]; text: string } {
  if (tool !== VOICE_SEARCH_TOOL.name) return { passages: [], text: "" };
  const passages = index?.search(typeof query === "string" ? query : "") ?? [];
  return { passages, text: passages.length ? passages.join("\n\n---\n\n") : NOT_FOUND };
}

/**
 * The events that answer the search calls of a response.done: one function_call_output per call, then a response.create so the model goes on.
 * `items` are the ids of the calls and their outputs; the caller deletes them once the answer is done, so the passages are not billed on every later turn.
 */
export function answerSearches(e: ToolEvent, index: PageIndex | undefined, newId: () => string): { events: object[]; items: string[] } | undefined {
  const calls = (e.response?.output ?? []).filter((o) => o.type === "function_call" && o.name === VOICE_SEARCH_TOOL.name && o.call_id);
  if (!calls.length) return undefined;
  const events: object[] = [];
  const items: string[] = [];
  for (const c of calls) {
    const id = newId();
    events.push({ type: "conversation.item.create", item: { id, type: "function_call_output", call_id: c.call_id, output: searchPage(index, c.name, parseQuery(c.arguments)).text } });
    items.push(id, ...(c.id ? [c.id] : []));
  }
  events.push({ type: "response.create" });
  return { events, items };
}

export const deleteItems = (items: string[]) => items.map((item_id) => ({ type: "conversation.item.delete", item_id }));
