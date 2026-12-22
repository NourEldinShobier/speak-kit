import { describe, expect, it, vi } from "vite-plus/test";
import type { RewriteProviderList } from "../../../shared/dictation/contract";
import { checkKey, needsKey, rowView, startService, turnOn, type Bridge } from "./model";

const fake = (over: Partial<Bridge> = {}): Bridge => ({
  rewriteProviders: vi.fn(),
  rewriteTestKey: vi.fn(async () => ({ ok: true as const, model: "m" })),
  rewriteSaveKey: vi.fn(async () => ({ ok: true as const, model: "m" })),
  rewriteRemoveKey: vi.fn(),
  rewriteSetWriter: vi.fn(async () => ({ ok: true as const })),
  rewriteTry: vi.fn(),
  ...over,
});

const list = (writer: RewriteProviderList["writer"], groq: boolean): RewriteProviderList => ({
  writer,
  canEncrypt: true,
  providers: [
    { id: "openai", name: "OpenAI", keyUrl: "", hasKey: false },
    { id: "groq", name: "Groq", keyUrl: "", hasKey: groq },
  ],
});

describe("tidying state", () => {
  it("marks only an online writer as offline", () => {
    expect(rowView("local", false)).toEqual({ offline: false });
    expect(rowView("openai", false)).toEqual({ service: "OpenAI", offline: true });
    expect(rowView("groq", true)).toEqual({ service: "Groq", offline: false });
  });

  it("opens on the service in use, else on the one with a key", () => {
    expect(startService(list("openai", true))).toBe("openai");
    expect(startService(list("local", true))).toBe("groq");
    expect(startService(list("local", false))).toBe("openai");
  });

  it("asks for a key again only when there is none or the saved one is refused", () => {
    expect(needsKey(false, false)).toBe(true);
    expect(needsKey(true, true)).toBe(true);
    expect(needsKey(true, false)).toBe(false);
  });

  it("reports why a key did not check", async () => {
    expect(await checkKey(fake(), "openai", "k")).toBe("works");
    expect(await checkKey(fake({ rewriteTestKey: async () => ({ ok: false, code: "unreachable" }) }), "openai", "k")).toBe("unreachable");
    expect(await checkKey(fake({ rewriteTestKey: () => Promise.reject(new Error("x")) }), "openai")).toBe("failed");
  });

  it("changes the writer only after the key is saved", async () => {
    const refused = fake({ rewriteSaveKey: async () => ({ ok: false, code: "refused" }) });
    expect(await turnOn(refused, "groq", "k")).toBe("refused");
    expect(refused.rewriteSetWriter).not.toHaveBeenCalled();
    const good = fake();
    expect(await turnOn(good, "groq", "k")).toBe("works");
    expect(good.rewriteSetWriter).toHaveBeenCalledWith("groq");
  });

  it("turns a saved key on without saving again", async () => {
    const bridge = fake();
    await turnOn(bridge, "openai");
    expect(bridge.rewriteSaveKey).not.toHaveBeenCalled();
  });
});
