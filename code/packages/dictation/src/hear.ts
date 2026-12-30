import { chunkPcm, QUIET_PEAK } from "./capture/policy";
import { skipPauses } from "./capture/outage";
import type { Settings } from "./settings";
import type { Clip, DictationDeps, OnlineSpeech, TranscribeResult } from "./types";

interface Speech {
  deps: Pick<DictationDeps, "transcriber">;
  settings: Pick<Settings, "language" | "skipPauses">;
}

const peakOf = (pcm: Float32Array): number => {
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  return peak;
};

/** What goes to the speech model with the audio: the words to expect, and the keyboard layout of the window. */
export type Ask = { prompt: string; layout: string | undefined; live?: boolean; signal?: AbortSignal; sending?(service: OnlineSpeech["service"] | undefined): void };

/** Transcribes a take of any length: a long one goes to the model in pieces, pieces with no sound are skipped, and the texts are joined. */
export async function hear(ctx: Speech, clip: Clip, ask: Ask): Promise<TranscribeResult & { droppedMs?: number }> {
  if (ctx.settings.skipPauses) {
    const cut = skipPauses(clip.pcm, clip.sampleRate);
    if (cut.droppedMs > 0) {
      const r = await hearAll(ctx, { ...clip, pcm: cut.pcm }, ask);
      // Trimming only helps when it kept the speech: an empty answer or a failure is tried again on the whole recording.
      if (r.ok && r.text) return { ...r, droppedMs: cut.droppedMs };
    }
  }
  return hearAll(ctx, clip, ask);
}

/** What the pieces of a long take have said so far. */
interface Pieces {
  texts: string[];
  language?: string | undefined;
  model?: string | undefined;
  online?: OnlineSpeech | undefined;
}

function addPiece(all: Pieces, r: Extract<TranscribeResult, { ok: true }>): void {
  if (r.text) all.texts.push(r.text);
  all.language ??= r.language;
  all.model ??= r.model;
  // One piece done here marks the whole take.
  if (r.online && !all.online?.failed) all.online = r.online;
}

function joined({ texts, language, model, online }: Pieces): TranscribeResult {
  return { ok: true, text: texts.join(" "), ...(language !== undefined && { language }), ...(model !== undefined && { model }), ...(online && { online }) };
}

async function hearAll(ctx: Speech, clip: Clip, { prompt, layout, live, signal, sending }: Ask): Promise<TranscribeResult> {
  const extra = { ...(layout && { layout }), ...(prompt && { prompt }), ...(live && { live }), ...(signal && { signal }), ...(sending && { sending }) };
  const req = (c: Clip) => ctx.deps.transcriber.transcribe({ clip: c, language: ctx.settings.language, ...extra });
  const pieces = chunkPcm(clip.pcm, clip.sampleRate);
  if (pieces.length === 1) return req(clip);
  const all: Pieces = { texts: [] };
  // One piece at a time: each piece's deadline starts when it is sent, and a failure stops the rest.
  for (const pcm of pieces) {
    const peak = peakOf(pcm);
    if (peak < QUIET_PEAK) continue;
    const r = await req({ ...clip, pcm, peak });
    if (!r.ok) return r;
    addPiece(all, r);
  }
  return joined(all);
}
