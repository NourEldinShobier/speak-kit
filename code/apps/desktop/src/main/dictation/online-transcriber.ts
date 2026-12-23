import type { Clip, Transcriber, TranscribeResult } from "@speakkit/dictation";
import type { RewriteProviderId, RewriteWriter } from "../../shared/dictation/settings";
import { encodeWav } from "./audio-store";
import { failureOf, isSafeBaseUrl, RewriteFailure, type RewriteFailureReason } from "./openai-rewriter";
import { toNull } from "../../shared/ignore";

/** Longest one piece may take, upload included. */
export const SPEECH_TIMEOUT_MS = 8000;
/** After a failure this computer does the work for this long, so later pieces and the next dictation do not wait again. */
export const SPEECH_PAUSE_MS = 60_000;

export const SPEECH_MODELS: Record<RewriteProviderId, string> = { openai: "gpt-transcribe", groq: "whisper-large-v3-turbo" };

export interface SpeechTarget {
  /** Up to and including the version part. */
  baseUrl: string;
  hasKey(): Promise<boolean>;
  readKey(): Promise<string | null>;
  fetch: typeof fetch;
}

interface Deps {
  local: Transcriber;
  /** The speech choice, read for every piece. */
  choice(): RewriteWriter;
  target(id: RewriteProviderId): SpeechTarget;
  /** A piece could not be done online. Never carries the key, the audio or the text. */
  failed?(id: RewriteProviderId, reason: RewriteFailureReason): void;
  now?(): number;
  timeoutMs?: number;
}

type Request = Parameters<Transcriber["transcribe"]>[0];

const languageOf = ({ language, layout }: Request): string | undefined => {
  if (language === "keyboard") return layout;
  return language === "auto" ? undefined : language;
};

async function send(id: RewriteProviderId, req: Request, o: { target: SpeechTarget; key: string; signal: AbortSignal }): Promise<TranscribeResult> {
  const t = o.target;
  if (!isSafeBaseUrl(t.baseUrl)) throw new RewriteFailure("unreachable");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(encodeWav(req.clip as Clip))], { type: "audio/wav" }), "audio.wav");
  form.append("model", SPEECH_MODELS[id]);
  form.append("response_format", "json");
  const language = languageOf(req);
  if (language) form.append(id === "openai" ? "languages[]" : "language", language);
  const res = await t.fetch(`${t.baseUrl}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${o.key}` }, body: form, redirect: "error", signal: o.signal });
  // An answer that is not JSON is reported by the status or shape check below.
  const body = (await res.json().catch(toNull)) as { text?: unknown } | undefined;
  if (!res.ok) throw new RewriteFailure(failureOf(res.status, body));
  if (typeof body?.text !== "string") throw new RewriteFailure("bad-answer");
  return { ok: true, text: body.text.trim(), ...(language && { language }), model: SPEECH_MODELS[id], online: { service: id } };
}

/**
 * The speech model on this computer, with an online service in front of it for live takes when the person turned one on.
 * Any failure does the same piece here; it never tries the other service. A cancel by the person sends and transcribes nothing more.
 */
export function createOnlineTranscriber(d: Deps): Transcriber & { resume(): void } {
  const now = d.now ?? Date.now;
  let pausedUntil = 0;

  const here = async (req: Request, service: RewriteProviderId): Promise<TranscribeResult> => {
    req.sending?.(undefined);
    const r = await d.local.transcribe(req);
    return r.ok ? { ...r, online: { service, failed: true } } : r;
  };

  /** One try at the service with its saved key and time limit. Throws a RewriteFailure for what it can name. */
  const askService = async (id: RewriteProviderId, target: SpeechTarget, req: Request): Promise<TranscribeResult> => {
    const key = await target.readKey();
    if (!key) throw new RewriteFailure("no-key");
    const limit = AbortSignal.timeout(d.timeoutMs ?? SPEECH_TIMEOUT_MS);
    const signal = req.signal ? AbortSignal.any([req.signal, limit]) : limit;
    req.sending?.(id);
    try {
      return await send(id, req, { target, key, signal });
    } catch (e) {
      if (limit.aborted) throw new RewriteFailure("timeout");
      throw e;
    }
  };

  return {
    resume: () => void (pausedUntil = 0),
    async transcribe(req) {
      const id = d.choice();
      if (!req.live || id === "local") return d.local.transcribe(req);
      const cancelled: TranscribeResult = { ok: false, code: "failed" };
      if (req.signal?.aborted) return cancelled;
      const t = d.target(id);
      // A saved choice with no saved key reads as this computer.
      if (!(await t.hasKey())) return d.local.transcribe(req);
      // Nothing is asked during the pause, so the take is not marked as the service's failure.
      if (now() < pausedUntil) return d.local.transcribe(req);
      try {
        return await askService(id, t, req);
      } catch (e) {
        if (req.signal?.aborted) return cancelled;
        pausedUntil = now() + SPEECH_PAUSE_MS;
        d.failed?.(id, e instanceof RewriteFailure ? e.reason : "unreachable");
        return here(req, id);
      }
    },
  };
}
