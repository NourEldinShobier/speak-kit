import * as v from "valibot";
import { REWRITE_MS, rewritePass, type Rewriter } from "@speakkit/dictation";
import { REWRITE_PROVIDERS, type RewriteProviderId, type RewriteWriter } from "../../shared/dictation/settings";
import { TRY_SAMPLE, type RewriteTryResult } from "../../shared/dictation/contract";
import type { RewriteKeyFailure, RewriteKeyResult, RewriteProviderList, RewriteSaveResult } from "../../shared/dictation/contract";
import type { KeyStore } from "../voice-chat/key-store";
import { createRemoteRewriter, failureOf, isSafeBaseUrl, RewriteFailure, type RewriteFailureReason, type RewriteProvider } from "./openai-rewriter";
import { toNull } from "../../shared/ignore";

/** Model names as of December 2026, from developers.openai.com/api/docs and console.groq.com/docs. */
export const PROVIDERS: Record<RewriteProviderId, RewriteProvider> = {
  openai: {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    keyUrl: "https://platform.openai.com/api-keys",
    keyShape: /^sk-[A-Za-z0-9_-]{17,396}$/,
    preferred: ["gpt-6-luna", "gpt-6.1-terra"],
    // The reasoning models refuse a temperature and, unless told not to, think before they answer.
    params: (model) => (model.startsWith("gpt-6") ? { reasoning_effort: "none" } : { temperature: 0.2 }),
  },
  groq: {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    keyShape: /^gsk_[A-Za-z0-9_-]{16,396}$/,
    preferred: ["openai/gpt-oss-20b", "openai/gpt-oss-120b"],
    params: () => ({ temperature: 0.2, reasoning_effort: "low", include_reasoning: false }),
  },
};

const modelsSchema = v.object({ data: v.array(v.object({ id: v.string() })) });
const TEST_MS = 5000;

interface Listing {
  provider: RewriteProvider;
  key: string;
  signal: AbortSignal;
  fetch: typeof fetch;
}

/** GET /models, then the first preferred model in the list. A redirect is refused: the key goes to the named host only. Never rejects, and keeps no error text. */
export async function pickModel({ provider, key, signal, fetch }: Listing): Promise<{ ok: true; model: string } | { ok: false; code: RewriteFailureReason }> {
  if (!isSafeBaseUrl(provider.baseUrl)) return { ok: false, code: "unreachable" };
  try {
    const res = await fetch(`${provider.baseUrl}/models`, { headers: { Authorization: `Bearer ${key}` }, redirect: "error", signal });
    // An answer that is not JSON is reported by the status or shape check below.
    const body: unknown = await res.json().catch(toNull);
    if (!res.ok) return { ok: false, code: failureOf(res.status, body) };
    const parsed = v.safeParse(modelsSchema, body);
    if (!parsed.success) return { ok: false, code: "bad-answer" };
    const listed = new Set(parsed.output.data.map((m) => m.id));
    const model = provider.preferred.find((m) => listed.has(m));
    return model ? { ok: true, model } : { ok: false, code: "no-model" };
  } catch {
    return { ok: false, code: "unreachable" };
  }
}

interface Deps {
  stores: Record<RewriteProviderId, KeyStore>;
  fetch?: typeof fetch;
  /** Tests point a provider at a fake server on this computer. */
  baseUrls?: Partial<Record<RewriteProviderId, string | undefined>>;
  warn?(title: string, detail: string): void;
}

const testFailure = (code: RewriteFailureReason): RewriteKeyFailure => (code === "refused" || code === "no-model" ? code : "unreachable");

/** The connection to each service, and the model it is asked with (remembered until the service says there is no such model). */
function remoteWriters(d: Deps) {
  const doFetch = d.fetch ?? fetch;
  const models = new Map<RewriteProviderId, string>();
  const providerOf = (id: RewriteProviderId): RewriteProvider => ({ ...PROVIDERS[id], baseUrl: d.baseUrls?.[id] ?? PROVIDERS[id].baseUrl });
  /** The model this service writes with, asked for once and then remembered. */
  const modelOf = async (id: RewriteProviderId, key: string, signal: AbortSignal): ReturnType<typeof pickModel> => {
    const known = models.get(id);
    if (known) return { ok: true, model: known };
    const r = await pickModel({ provider: providerOf(id), key, signal, fetch: doFetch });
    if (r.ok) models.set(id, r.model);
    return r;
  };

  const remote = (id: RewriteProviderId, readKey: () => Promise<string | null>, failed: (reason: RewriteFailureReason, req: Parameters<Rewriter["rewrite"]>[0]) => void): Rewriter =>
    createRemoteRewriter({
      provider: providerOf(id),
      readKey,
      fetch: doFetch,
      model: async (key, signal) => {
        const r = await modelOf(id, key, signal);
        if (!r.ok) throw new RewriteFailure(r.code);
        return r.model;
      },
      failed: (reason, req) => {
        if (reason === "no-model") models.delete(id);
        failed(reason, req);
      },
    });
  return { doFetch, models, providerOf, modelOf, remote };
}

/** One pass outside a dictation, under the same deadline and the same checks on the answer. */
async function tidy(rewriter: Rewriter, spoken: Omit<Parameters<typeof rewritePass>[0], "rewriter" | "skip">): Promise<string | undefined> {
  const skip = AbortSignal.timeout(REWRITE_MS);
  const r = await rewritePass({ ...spoken, rewriter, skip });
  return r.outcome === "rewritten" ? r.text.trimEnd() : undefined;
}

/** Testing, saving and removing a service's key. A saved or removed key also settles the remembered model. */
function keyActions(d: Deps, { doFetch, models, providerOf }: ReturnType<typeof remoteWriters>) {
  const test = async (id: RewriteProviderId, key: string): Promise<RewriteKeyResult> => {
    const provider = providerOf(id);
    if (!provider.keyShape.test(key)) return { ok: false, code: "refused" };
    const r = await pickModel({ provider, key, signal: AbortSignal.timeout(TEST_MS), fetch: doFetch });
    return r.ok ? r : { ok: false, code: testFailure(r.code) };
  };

  return {
    /** Tries the given key, or the saved one. */
    async testKey(id: RewriteProviderId, raw?: string): Promise<RewriteKeyResult> {
      const key = raw === undefined ? await d.stores[id].read() : raw.trim();
      return key ? test(id, key) : { ok: false, code: "no-key" };
    },
    /** Saves a key that works; anything else saves nothing. */
    async saveKey(id: RewriteProviderId, raw: string): Promise<RewriteSaveResult> {
      if (!d.stores.openai.canEncrypt()) return { ok: false, code: "encryption-unavailable" };
      const key = raw.trim();
      const r = await test(id, key);
      if (!r.ok) return r;
      try {
        if (!(await d.stores[id].save(key))) return { ok: false, code: "encryption-unavailable" };
      } catch (e) {
        d.warn?.("rewrite: key could not be saved", (e as NodeJS.ErrnoException).code ?? "unknown");
        return { ok: false, code: "save-failed" };
      }
      models.set(id, r.model);
      return r;
    },
    async removeKey(id: RewriteProviderId): Promise<void> {
      models.delete(id);
      await d.stores[id].remove();
    },
  };
}

/** The online writers: their keys (never handed back to a caller), the key test, and the model each one is asked with. */
export function createRewriteProviders(d: Deps) {
  const writers = remoteWriters(d);
  const { doFetch, providerOf, modelOf, remote } = writers;
  const canEncrypt = () => d.stores.openai.canEncrypt();

  return {
    canEncrypt,
    /** The model and its request fields, for another writer that uses this service with a key of its own. */
    async writerModel(id: RewriteProviderId, key: string, signal: AbortSignal): Promise<{ ok: true; model: string; params: Record<string, unknown> } | { ok: false; code: RewriteFailureReason }> {
      const r = await modelOf(id, key, signal);
      return r.ok ? { ...r, params: PROVIDERS[id].params(r.model) } : r;
    },
    hasKey: (id: RewriteProviderId) => d.stores[id].has(),
    /** What the dialog may know. A saved choice of a service with no key reads as this computer. */
    /** What online speech to text needs from a service: the same address and saved key as tidying. */
    speechTarget: (id: RewriteProviderId) => ({ baseUrl: providerOf(id).baseUrl, hasKey: () => d.stores[id].has(), readKey: () => d.stores[id].read(), fetch: doFetch }),
    async list(writer: RewriteWriter, speech: RewriteWriter = "local"): Promise<RewriteProviderList> {
      const providers = await Promise.all(REWRITE_PROVIDERS.map(async (id) => ({ id, name: PROVIDERS[id].name, keyUrl: PROVIDERS[id].keyUrl, hasKey: await d.stores[id].has() })));
      const usable = (w: RewriteWriter) => (canEncrypt() && providers.some((p) => p.id === w && p.hasKey) ? w : "local");
      return { providers, writer: usable(writer), speech: usable(speech), canEncrypt: canEncrypt() };
    },
    ...keyActions(d, writers),
    /** Tidies the made-up sample sentence with the given key, or the saved one. */
    async tryIt(id: RewriteProviderId, raw?: string): Promise<RewriteTryResult> {
      const readKey = async () => (raw === undefined ? d.stores[id].read() : raw.trim());
      const text = await tidy(
        remote(id, readKey, () => undefined),
        { text: TRY_SAMPLE },
      );
      return text === undefined ? { ok: false } : { ok: true, text };
    },
    /**
     * The writer for this service; `failed` hears why a dictation was not tidied and gets `again`, which tidies the same text once more
     * with the same service (never another one) and answers nothing when that fails too.
     */
    rewriter(id: RewriteProviderId, failed: (reason: RewriteFailureReason, again: () => Promise<string | undefined>) => void): Rewriter {
      const readKey = () => d.stores[id].read();
      return remote(id, readKey, (reason, { text, style, hints }) =>
        failed(reason, () =>
          tidy(
            remote(id, readKey, () => undefined),
            { text, ...(style && { style }), ...(hints && { hints }) },
          ),
        ),
      );
    },
  };
}
export type RewriteProviders = ReturnType<typeof createRewriteProviders>;
