import { describe, expect, it } from "vite-plus/test";
import { REALTIME_PRICES } from "./cost";
import { PageIndex } from "./search";
import { Turns } from "./turns";

const call = { type: "function_call", id: "item_1", name: "search_page", call_id: "call_1", arguments: '{"query":"parking"}' };
// 1000 audio tokens in and 200 out: $0.0448
const billed = { input_token_details: { audio_tokens: 1000 }, output_token_details: { audio_tokens: 200 } };

function setup() {
  const log: string[] = [];
  const turns = new Turns(REALTIME_PRICES["openai-realtime"], {
    send: (ev) => log.push(`send ${(ev as { type: string }).type}`),
    answered: () => log.push("answered"),
    cost: (usd) => log.push(`cost ${usd.toFixed(4)}`),
  });
  turns.index = new PageIndex("Parking costs two coins.");
  return { turns, log };
}

describe("search turns", () => {
  it("answers a search call without counting it as an answer, and deletes the tool items once the model has answered", () => {
    const { turns, log } = setup();
    turns.responseDone({ response: { output: [call] } });
    expect(log).toEqual(["send conversation.item.create", "send response.create"]);
    log.length = 0;
    turns.responseDone({ response: { output: [{ type: "message" }] } });
    expect(log).toEqual(["send conversation.item.delete", "send conversation.item.delete", "answered"]);
    log.length = 0;
    turns.responseDone({ response: { output: [{ type: "message" }] } });
    expect(log).toEqual(["answered"]); // nothing left to delete
  });
});

describe("the bill", () => {
  it("is what all responses have cost so far; a response without usage adds nothing", () => {
    const { turns, log } = setup();
    turns.responseDone({ response: { usage: billed } });
    turns.responseDone({});
    turns.responseDone({ response: { usage: billed } });
    expect(log.filter((l) => l.startsWith("cost"))).toEqual(["cost 0.0448", "cost 0.0896"]);
  });
});
