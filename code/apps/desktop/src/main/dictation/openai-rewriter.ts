import { DEFAULT_TEMPLATE, dictationMessage, GUARD, hintBlock, resolveStyle, systemFor, type Hint, type LanguageProfile, type Rewriter, type RewriteStyle } from "@speakkit/dictation";
import type { RewriteProviderId } from "../../shared/dictation/settings";
import { mapFailure } from "../voice-chat/openai";
import { toNull } from "../../shared/ignore";

const CASE_NOTE = { sentence: "", keep: " Do not change any capital or small letter." } as const;

/** The system prompt: the task of the template or of the person's own style (Tidy when that style is gone), then the clean-up choices about capitals and the final full stop (told to the model, not left to it), the spots that may be misheard words, then the guard; for text in a language with a profile, its wording. */
export const instructions = (style?: RewriteStyle, hints: readonly Hint[] = [], language?: LanguageProfile): string => {
  const case_ = style ? CASE_NOTE[style.capitals] : "";
  const stop = style?.stripFinalStop ? " Do not end the text with a full stop." : "";
  const misheard = hints.length ? ` ${hintBlock(hints)}` : "";
  const system = `${resolveStyle(style?.template ?? DEFAULT_TEMPLATE, style?.styles).prompt}${case_}${stop}${misheard} ${GUARD}`;
  return systemFor(system, language);
};

/** Why an online writer did not tidy a dictation. */
export type RewriteFailureReason = "no-key" | "refused" | "no-credit" | "rate-limited" | "unreachable" | "timeout" | "no-model" | "bad-answer" | "service-error";

/** Carries the reason and nothing else: no key, no address, no text from the service. */
export class RewriteFailure extends Error {
  readonly reason: RewriteFailureReason;
  constructor(reason: RewriteFailureReason) {
    super(reason);
    this.reason = reason;
  }
}

/** One online rewriting service with the OpenAI shape of requests. */
export interface RewriteProvider {
  id: RewriteProviderId;
  name: string;
  /** Up to and including the version part. */
  baseUrl: string;
  /** Where a person gets a key. */
  keyUrl: string;
  keyShape: RegExp;
  /** Models in the order they are wanted; the first one the provider lists is used. */
  preferred: readonly string[];
  /** The request settings the model takes besides its messages. */
  params(model: string): Record<string, unknown>;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A key may travel only over https, or over plain http to this computer. */
export function isSafeBaseUrl(url: string): boolean {
  const u = URL.parse(url);
  return !!u && (u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)));
}

/** What an error status means; the body is read for the quota case only. */
export function failureOf(status: number, body: unknown): RewriteFailureReason {
  const code = mapFailure(status, body);
  if (code === "key-rejected") return "refused";
  return code === "no-credit" || code === "rate-limited" ? code : "service-error";
}

interface Options {
  provider: RewriteProvider;
  /** The saved key, read when needed and not kept; null when there is none. */
  readKey(): Promise<string | null>;
  model(key: string, signal: AbortSignal): Promise<string>;
  failed(reason: RewriteFailureReason, req: Parameters<Rewriter["rewrite"]>[0]): void;
  fetch: typeof fetch;
}

type Request = Parameters<Rewriter["rewrite"]>[0];

async function ask(o: Options, { text, signal, style, hints, language }: Request): Promise<string> {
  const key = await o.readKey();
  if (!key) throw new RewriteFailure("no-key");
  if (!isSafeBaseUrl(o.provider.baseUrl)) throw new RewriteFailure("unreachable");
  const model = await o.model(key, signal);
  signal.throwIfAborted(); // the deadline may have passed while the key was read
  const res = await o.fetch(`${o.provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      ...o.provider.params(model),
      messages: [
        { role: "system", content: instructions(style, hints, language) },
        { role: "user", content: dictationMessage(text, language) },
      ],
    }),
    redirect: "error",
    signal,
  });
  // An answer that is not JSON is reported by the status or shape check below.
  const body = (await res.json().catch(toNull)) as { choices?: { message?: { content?: unknown } }[] } | null;
  if (!res.ok) throw new RewriteFailure(res.status === 404 ? "no-model" : failureOf(res.status, body));
  const out = body?.choices?.[0]?.message?.content;
  if (typeof out !== "string" || !out.trim()) throw new RewriteFailure("bad-answer");
  return out;
}

/** Sends one dictation to an online service for a light tidy. Any failure throws: the pass falls back to the text as said. A skip by the person is not a failure. */
export function createRemoteRewriter(o: Options): Rewriter {
  return {
    async rewrite(req) {
      try {
        return await ask(o, req);
      } catch (e) {
        const timedOut = req.signal.aborted && (req.signal.reason as Error | undefined)?.name === "TimeoutError";
        let reason: RewriteFailureReason = e instanceof RewriteFailure ? e.reason : "unreachable";
        if (timedOut) reason = "timeout";
        if (timedOut || !req.signal.aborted) o.failed(reason, req);
        throw new RewriteFailure(reason);
      }
    },
  };
}
