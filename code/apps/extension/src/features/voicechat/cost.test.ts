import { describe, expect, it } from "vite-plus/test";
import { REALTIME_PRICES, geminiCost, liveBackendCost, liveCost, responseCost as cost, type RealtimeUsage } from "./cost";

const responseCost = (u: RealtimeUsage) => cost(u, REALTIME_PRICES["openai-realtime"]);

describe("responseCost", () => {
  it("prices audio and text in and out at their own rates", () => {
    // 1000 audio in ($0.032) + 500 text in ($0.002) + 100 audio out ($0.0064) + 50 text out ($0.0012)
    const usage = { input_token_details: { audio_tokens: 1000, text_tokens: 500 }, output_token_details: { audio_tokens: 100, text_tokens: 50 } };
    expect(responseCost(usage)).toBeCloseTo(0.0416, 6);
  });

  it("bills cached tokens at the cached rate, split by modality when the report gives the split", () => {
    const usage = { input_token_details: { audio_tokens: 1000, text_tokens: 10_000, cached_tokens: 9000, cached_tokens_details: { text_tokens: 8000, audio_tokens: 1000 } } };
    // text: 2000 fresh ($0.008) + 8000 cached ($0.0032); audio: 0 fresh + 1000 cached ($0.0004)
    expect(responseCost(usage)).toBeCloseTo(0.0116, 6);
  });

  it("without a split the cache counts as text first", () => {
    expect(responseCost({ input_token_details: { text_tokens: 10_000, cached_tokens: 9000 } })).toBeCloseTo(0.0076, 6);
  });

  it("ignores missing and nonsense numbers", () => {
    expect(responseCost({})).toBe(0);
    expect(responseCost({ output_token_details: { audio_tokens: -5, text_tokens: Number.NaN } })).toBe(0);
  });
});

describe("the other prices", () => {
  it("the mini model has its own list, with cached text and audio apart", () => {
    const usage = {
      input_token_details: { audio_tokens: 2000, text_tokens: 2000, cached_tokens_details: { audio_tokens: 1000, text_tokens: 1000 } },
      output_token_details: { audio_tokens: 100, text_tokens: 100 },
    };
    // text 1000 at 0.6 and 1000 at 0.06, audio 1000 at 10 and 1000 at 0.3, out 100 at 2.4 and 100 at 20
    expect(cost(usage, REALTIME_PRICES["openai-realtime-mini"])).toBeCloseTo((600 + 60 + 10_000 + 300 + 240 + 2000) / 1e6, 9);
  });

  it("Gemini: each modality at its price, cached input at the cached price, thinking and tool tokens too", () => {
    const usd = geminiCost({
      input_tokens_by_modality: [
        { modality: "TEXT", tokens: 4000 },
        { modality: "audio", tokens: 500 },
      ],
      cached_tokens_by_modality: [{ modality: "text", tokens: 3000 }],
      output_tokens_by_modality: [{ modality: "audio", tokens: 200 }],
      total_thought_tokens: 100,
      total_tool_use_tokens: 40,
    });
    expect(usd).toBeCloseTo((1000 * 0.75 + 3000 * 0.0375 + 500 * 3 + 200 * 12 + 100 * 4.5 + 40 * 0.75) / 1e6, 9);
  });

  it("Gemini: without a split, or for an unknown modality, everything counts as audio; nonsense counts as nothing", () => {
    expect(geminiCost({ total_input_tokens: 1000, total_cached_tokens: 400, total_output_tokens: 100 })).toBeCloseTo((600 * 3 + 400 * 0.15 + 100 * 12) / 1e6, 9);
    expect(geminiCost({ input_tokens_by_modality: [{ modality: "smell", tokens: 1000 }] })).toBeCloseTo(0.003, 9);
    expect(geminiCost({ total_input_tokens: Number.NaN, total_output_tokens: -3 })).toBe(0);
  });

  it("GPT-Live: five cents a minute with 15 seconds at least, and the backend by its tokens", () => {
    expect(liveCost(0)).toBeCloseTo(0.0125, 9);
    expect(liveCost(600)).toBeCloseTo(0.5, 9);
    expect(liveBackendCost({ input_tokens: 2000, output_tokens: 100, input_tokens_details: { cached_tokens: 1500 } })).toBeCloseTo((500 * 0.1 + 1500 * 0.01 + 100 * 0.5) / 1e6, 12);
  });
});
