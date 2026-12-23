import { responseCost, type RealtimePrice, type RealtimeUsage } from "./cost";
import type { PageIndex } from "./search";
import { answerSearches, deleteItems, type ToolEvent } from "./search-tool";

export interface TurnHooks {
  /** a client event for the model (a search answer, an item delete) */
  send(ev: object): void;
  /** a response finished that was an answer, not a search call */
  answered(): void;
  /** what the responses have cost so far */
  cost(usd: number): void;
}

/**
 * What each finished response of a Realtime model means for the bill and for the context: its usage is metered, a search call is answered from the page, and the
 * tool items are dropped again at the next answer.
 */
export class Turns {
  /** set when the page is only outlined in the instructions */
  index: PageIndex | undefined;
  private usd = 0;
  private items: string[] = [];
  private seq = 0;
  private readonly price: RealtimePrice;
  private readonly hooks: TurnHooks;

  constructor(price: RealtimePrice, hooks: TurnHooks) {
    this.price = price;
    this.hooks = hooks;
  }

  /** A response.done; one without usage is not billed. */
  responseDone(e: ToolEvent & { response?: { usage?: RealtimeUsage } }) {
    const answer = answerSearches(e, this.index, () => `sk_search_${++this.seq}`);
    if (answer) {
      this.items.push(...answer.items);
      answer.events.forEach((ev) => this.hooks.send(ev));
    } else {
      deleteItems(this.items).forEach((ev) => this.hooks.send(ev)); // the passages would be billed again on every later turn
      this.items = [];
      this.hooks.answered();
    }
    const usage = e.response?.usage;
    if (usage) this.hooks.cost((this.usd += responseCost(usage, this.price)));
  }
}
