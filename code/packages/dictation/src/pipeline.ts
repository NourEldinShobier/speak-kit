import { chunkPcm, QUIET_PEAK } from "./capture/policy";
import { skipPauses } from "./capture/outage";
import { applyCorrections, type Applied } from "./corrections/apply";
import { findHints, type Hint } from "./corrections/hints";
import type { History } from "./history";
import { applyMode, DEFAULT_MODE_ID, resolveMode, type Mode } from "./modes/modes";
import { withAppTone } from "./modes/tones";
import { rewritePass, type RewriteOutcome, type RewriteStyle } from "./modes/rewrite";
import { planPaste, type Target } from "./paste-plan";
import { applyRules } from "./rules";
import { spaceBefore } from "./spacing";
import { stripTailCredit } from "./tail-filter";
import { activeFixes, buildPrompt, hintFixes, swapRules, usableTerms } from "./vocabulary";
import type { Settings } from "./settings";
import type { CaptureResult, Clip, DictationDeps, DictationErrorCode, Notice, OnlineSpeech, TranscribeResult } from "./types";

export interface Job {
  /** The recording once stopped; undefined when it never started. */
  clip: Promise<Clip | undefined>;
  /** The window the key was pressed in. */
  target: Promise<Target | undefined>;
  /** Dictated without text clean-up or replacements. */
  raw?: boolean;
  /** A take found on disk after the app stopped in the middle of it; there is no window to paste into. */
  restored?: boolean;
  /** A cancelled take brought back with Undo: it is run like a new one. */
  again?: boolean;
  /** The text goes here and not into a window; it is saved in the history as printed. */
  print?: (result: CaptureResult) => void;
}

export type Outcome = { error: DictationErrorCode } | { notice: Notice };

export interface Context {
  deps: Pick<DictationDeps, "transcriber" | "inserter" | "clock" | "keepClip" | "log" | "audio" | "rewriter">;
  history: History;
  settings: Settings;
  /** Called when the text is ready and insertion starts. */
  inserting(): void;
  /** For a live take: `to` hears which service the audio is going to; `signal` fires when the person cancels then. */
  sending?(): { signal: AbortSignal; to(service: OnlineSpeech["service"] | undefined): void; end(): void };
  /** Called when the rewrite starts: the signal fires when the person skips it; `end` is called when it is over. */
  rewriting(): { signal: AbortSignal; end(): void };
  /** Takes work that must not hold the paste up (the history write, the kept recording); without it the job waits for it before it ends. */
  background?(work: Promise<void>): void;
}

type Heard = Extract<TranscribeResult, { ok: true }>;

/** Longest an optional step (a window read, the history write, bringing a window back) may hold the text up before it is passed on without it. */
export const STAGE_MS = 2000;
/** Longest the paste or typing step may run before the take is reported as failed; typing a long text is slow, so this is far above STAGE_MS. */
export const INSERT_MS = 20_000;
/** Reading the character before the caret is a nicety: when it takes longer the text goes in unchanged. */
const CARET_MS = 300;
/** Longest the rewrite pass may hold the text up: after it the corrected, un-rewritten text goes in. */
export const REWRITE_MS = 7000;

/**
 * Runs one optional stage with a deadline. When it fails or runs out of time the caller gets `fallback` (the input it already had) and one log line
 * naming the stage; the text is never held back by a stage that is not needed to produce it.
 */
export function within<T>(ctx: Pick<Context, "deps">, stage: { name: string; ms: number; fallback: T }, work: () => Promise<T>): Promise<T> {
  const { name, ms, fallback } = stage;
  return new Promise<T>((resolve) => {
    let done = false;
    const settle = (value: T, why?: string) => {
      if (done) return;
      done = true;
      cancel();
      try {
        if (why) ctx.deps.log?.(name, why);
      } catch {
        // a broken log must not hold the text up
      }
      resolve(value);
    };
    const cancel = ctx.deps.clock.after(ms, () => settle(fallback, "timeout"));
    Promise.resolve()
      .then(work)
      .then(
        (v) => settle(v),
        () => settle(fallback, "failed"),
      );
  });
}

const peakOf = (pcm: Float32Array): number => {
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  return peak;
};

/** What goes to the speech model with the audio: the words to expect, and the keyboard layout of the window. */
type Ask = { prompt: string; layout: string | undefined; live?: boolean; signal?: AbortSignal; sending?(service: OnlineSpeech["service"] | undefined): void };

/** Transcribes a take of any length: a long one goes to the model in pieces, pieces with no sound are skipped, and the texts are joined. */
async function hear(ctx: Context, clip: Clip, ask: Ask): Promise<TranscribeResult & { droppedMs?: number }> {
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

async function hearAll(ctx: Context, clip: Clip, { prompt, layout, live, signal, sending }: Ask): Promise<TranscribeResult> {
  const extra = { ...(layout && { layout }), ...(prompt && { prompt }), ...(live && { live }), ...(signal && { signal }), ...(sending && { sending }) };
  const req = (c: Clip) => ctx.deps.transcriber.transcribe({ clip: c, language: ctx.settings.language, ...extra });
  const pieces = chunkPcm(clip.pcm, clip.sampleRate);
  if (pieces.length === 1) return req(clip);
  const texts: string[] = [];
  let language: string | undefined;
  let model: string | undefined;
  let online: OnlineSpeech | undefined;
  // One piece at a time: each piece's deadline starts when it is sent, and a failure stops the rest.
  for (const pcm of pieces) {
    const peak = peakOf(pcm);
    if (peak < QUIET_PEAK) continue;
    const r = await req({ ...clip, pcm, peak });
    if (!r.ok) return r;
    if (r.text) texts.push(r.text);
    language ??= r.language;
    model ??= r.model;
    // One piece done here marks the whole take.
    if (r.online && !online?.failed) online = r.online;
  }
  return { ok: true, text: texts.join(" "), ...(language !== undefined && { language }), ...(model !== undefined && { model }), ...(online && { online }) };
}

/** The foreground window, or undefined when it cannot be read. */
export async function foreground(inserter: DictationDeps["inserter"], log?: DictationDeps["log"]): Promise<Target | undefined> {
  try {
    return await inserter.target();
  } catch (e) {
    log?.("window", `unreadable: ${e instanceof Error ? e.name : "error"}`);
    return undefined; // an unreadable window is treated as "unknown", which copies instead of pasting
  }
}

const windowNow = (ctx: Context) => within(ctx, { name: "window", ms: STAGE_MS, fallback: undefined }, () => foreground(ctx.deps.inserter, ctx.deps.log));

/** The window the key was pressed in and the one in front now. A different window in front is replaced by the first; `returned` says that worked, `lost` that it did not. */
async function windows(ctx: Context, job: Job): Promise<{ target: Target | undefined; current: Target | undefined; lost: boolean; returned: boolean }> {
  // Both reads start together, so one deadline covers them.
  const [target, current] = await Promise.all([within(ctx, { name: "window", ms: STAGE_MS, fallback: undefined }, () => job.target), windowNow(ctx)]);
  const focus = ctx.deps.inserter.focus;
  const moved = !!target && !!current && current.id !== target.id && !current.passwordField;
  if (!moved || !focus) return { target, current, lost: false, returned: false };
  const back = await within(ctx, { name: "return-to-app", ms: STAGE_MS, fallback: false }, () => focus(target));
  return { target, current: back ? await windowNow(ctx) : current, lost: !back, returned: back };
}

function kindOf(clip: Clip, job: Job): "raw" | "interrupted" | "restored" | undefined {
  if (job.restored) return "restored";
  if (clip.interrupted) return "interrupted";
  return job.raw ? "raw" : undefined;
}

type Said = { clip: Clip; heard: Heard; text: string; rewrite?: RewriteOutcome; corrected?: Applied[] };

async function insert(ctx: Context, job: Job, said: Said & { settings: Settings; transcribeMs: number; droppedMs: number | undefined }): Promise<Outcome> {
  const { clip, heard, text, transcribeMs, droppedMs } = said;
  const { target, current, lost, returned } = await windows(ctx, job);
  const plan = planPaste({ target, current, settings: said.settings, interrupted: clip.interrupted === true });
  if (plan.method === "refuse") return { error: plan.reason };
  const app = (current ?? target)?.exe;
  const name = (current ?? target)?.name;
  const kind = kindOf(clip, job);
  let outcome: Outcome;
  if (lost) outcome = { error: "focus-failed" };
  else {
    let ok = false;
    try {
      const spacedText = await spaced(ctx, text, plan);
      // A paste step that never answers must not freeze the HUD and the queue behind it: the take fails, the text is still saved below.
      ok = (await within(ctx, { name: "insert", ms: INSERT_MS, fallback: { ok: false as const, code: "failed" as const } }, () => ctx.deps.inserter.insert({ text: spacedText, plan, ...(ctx.settings.pressEnter && !job.restored && !clip.replayed && !returned && plan.method !== "copy" && { enter: true }) }))).ok;
    } catch (e) {
      ctx.deps.log?.("insert", `failed: ${e instanceof Error ? e.name : "error"}`);
    }
    outcome = ok ? { notice: plan.method === "copy" ? { kind: "copied", reason: plan.reason } : { kind: "inserted" } } : { error: "insert-failed" };
  }
  // The history write comes after the paste and off its path; it runs even when the paste failed, so the text is never lost.
  const record = (async () => {
    const entryId = await within(ctx, { name: "history", ms: STAGE_MS, fallback: undefined }, () =>
      ctx.history.add({
        at: ctx.deps.clock.now(),
        text,
        raw: heard.text,
        durationMs: Math.round((clip.pcm.length / clip.sampleRate) * 1000),
        ...(app !== undefined && { app }),
        ...(heard.language !== undefined && { language: heard.language }),
        ...(heard.model !== undefined && { model: heard.model }),
        ...(heard.online && { online: heard.online }),
        ...(kind && { kind }),
        ...(name !== undefined && { displayName: name }),
        timings: { transcribeMs, ...(droppedMs && { pausesDroppedMs: droppedMs }) },
        outcome: "error" in outcome ? ("failed" as const) : plan.method === "copy" ? ("copied" as const) : ("sent" as const),
        ...(said.rewrite && { rewrite: said.rewrite }),
        ...(said.corrected?.length && { corrected: said.corrected }),
      }),
    );
    if (entryId && ctx.settings.keepRecordings && ctx.deps.audio) await keepRecording(ctx, entryId, clip);
  })();
  if (ctx.background) ctx.background(record);
  else await record;
  return outcome;
}

/** The text with a space in front when smart spacing is on and the character before the caret asks for one; the history keeps the text without it. */
async function spaced(ctx: Context, text: string, plan: ReturnType<typeof planPaste>): Promise<string> {
  const read = ctx.deps.inserter.caret;
  if (!ctx.settings.smartSpacing || !read || (plan.method !== "paste" && plan.method !== "type")) return text;
  return spaceBefore(text, await within(ctx, { name: "caret", ms: CARET_MS, fallback: undefined }, () => read.call(ctx.deps.inserter)));
}

async function printed(ctx: Context, job: Job, said: Said): Promise<undefined> {
  const { clip, heard, text } = said;
  await ctx.history.add({
    at: ctx.deps.clock.now(),
    text,
    raw: heard.text,
    durationMs: Math.round((clip.pcm.length / clip.sampleRate) * 1000),
    ...(heard.language !== undefined && { language: heard.language }),
    ...(heard.model !== undefined && { model: heard.model }),
    ...(heard.online && { online: heard.online }),
    kind: "printed",
    ...(said.rewrite && { rewrite: said.rewrite }),
    ...(said.corrected?.length && { corrected: said.corrected }),
  });
  job.print?.({ ok: true, text });
  return undefined;
}

/** Keeps the audio next to the history entry. A recording that cannot be saved leaves the entry without one; the dictation goes on. */
async function keepRecording(ctx: Context, id: string, clip: Clip): Promise<void> {
  try {
    const audio = await ctx.deps.audio?.save(id, clip);
    if (audio) await ctx.history.patch(id, { audio });
  } catch (e) {
    ctx.deps.log?.("recording", `not kept: ${e instanceof Error ? e.name : "error"}`); // the entry stays without audio
  }
}

const rewriteStyle = (s: Pick<Settings, "autoCapitalize" | "stripFinalStop" | "styles"> & { template: string }): RewriteStyle => ({
  capitals: s.autoCapitalize ? "sentence" : "keep",
  stripFinalStop: s.stripFinalStop,
  template: s.template,
  ...(s.styles.length && { styles: s.styles }),
});

/** A take with no sound is refused and kept; one cut short is kept too, and goes on. */
function checkClip(ctx: Context, clip: Clip): Outcome | undefined {
  if (clip.peak < QUIET_PEAK) {
    ctx.deps.keepClip?.(clip, "silent");
    return { error: "mic-silent" };
  }
  if (clip.interrupted) ctx.deps.keepClip?.(clip, "interrupted");
  return undefined;
}

/** The text rules of the mode in use, with the swaps of the words that apply in the program in front. */
function cleanUp(heard: Heard, eff: Settings, from: { language: string; exe: string | undefined }): string {
  return applyRules(heard.text, { ...eff, replacements: swapRules(eff.terms, from.exe), language: heard.language ?? from.language });
}

/** The speech engine's text for the take, with a made-up credit at the end removed; or why there is none. The take is kept when the engine fails. */
async function transcribe(ctx: Context, clip: Clip, ask: Ask): Promise<{ heard: Heard & { droppedMs?: number }; transcribeMs: number } | Outcome> {
  const from = ctx.deps.clock.now();
  const send = ask.live ? ctx.sending?.() : undefined;
  let said: Awaited<ReturnType<typeof hear>>;
  try {
    said = await hear(ctx, clip, { ...ask, ...(send && { signal: send.signal, sending: send.to }) });
  } finally {
    send?.end();
  }
  // Cancelled while sending: nothing is inserted and nothing more is transcribed.
  if (send?.signal.aborted) return { notice: { kind: "cancelled", undoable: true } };
  const transcribeMs = ctx.deps.clock.now() - from;
  if (!said.ok) {
    ctx.deps.keepClip?.(clip, "failed");
    return { error: said.code === "failed" ? "transcribe-failed" : said.code };
  }
  return { heard: { ...said, text: stripTailCredit(said.text, clip.pcm, clip.sampleRate) }, transcribeMs };
}

/** The rewrite pass, when the mode asks for one, it is switched on and a writer is there; otherwise undefined. */
async function rewriteStep(ctx: Context, eff: Settings & { template: string }, spoken: { text: string; hints: Hint[] }): Promise<{ text: string; outcome: RewriteOutcome } | undefined> {
  if (!eff.rewrite || !ctx.settings.rewrite.enabled || !ctx.deps.rewriter) return undefined;
  const wait = ctx.rewriting();
  const rewriter = ctx.deps.rewriter;
  // Skipping by the person and the timeout both stop the pass, so a stale rewrite never holds up the next job.
  const stop = new AbortController();
  if (wait.signal.aborted) stop.abort();
  else wait.signal.addEventListener("abort", () => stop.abort(), { once: true });
  try {
    // A rewrite that stalls or fails leaves the corrected text as it is.
    const r = await within(ctx, { name: "rewrite", ms: REWRITE_MS, fallback: undefined }, () => rewritePass({ ...spoken, rewriter, skip: stop.signal, style: rewriteStyle(eff) }));
    // The reason tells the writer a deadline from a skip by the person.
    if (!r) stop.abort(new DOMException("the rewrite took too long", "TimeoutError"));
    return r;
  } finally {
    wait.end();
  }
}

interface Polished {
  text: string;
  /** The learned fixes that changed the text. */
  corrected?: Applied[];
  rewrite?: RewriteOutcome;
}

/** The learned fixes for the program, then the rewrite pass with the spots that look like a misheard phrase of a word that was not caught. */
async function polish(ctx: Context, eff: Settings & { template: string }, { said, exe }: { said: string; exe: string | undefined }): Promise<Polished> {
  const fixed = applyCorrections(said, activeFixes(eff.terms, exe));
  const rewritten = await rewriteStep(ctx, eff, { text: fixed.text, hints: findHints(fixed.text, hintFixes(eff.terms, exe)) });
  return { text: rewritten?.text ?? fixed.text, ...(fixed.applied.length && { corrected: fixed.applied }), ...(rewritten && { rewrite: rewritten.outcome }) };
}

/** Apps in no mode rewrite only when the person chose a style for them; every other mode has its own choice. */
const withDefaultStyle = (mode: Mode, s: Pick<Settings, "rewriteDefault">): Mode =>
  mode.id === DEFAULT_MODE_ID && s.rewriteDefault !== "off" ? { ...mode, rewrite: true, template: s.rewriteDefault } : mode;

/** One log line per take: numbers only, never the spoken text. */
function logTake(ctx: Context, { clip, heard, transcribeMs }: { clip: Clip; heard: string; transcribeMs: number }): void {
  const length = Math.round((clip.pcm.length / clip.sampleRate) * 1000);
  const ending = clip.interrupted ? ", interrupted" : "";
  try {
    ctx.deps.log?.("take", `${length} ms, peak ${clip.peak.toFixed(3)}, heard ${heard.trim() ? "text" : "nothing"}, transcribed in ${transcribeMs} ms${ending}`);
  } catch {
    // a broken log must not hold the text up
  }
}

/** Recording to inserted text: silence check, transcription, text rules, rewrite, insertion plan, history. */
export async function runJob(ctx: Context, job: Job): Promise<Outcome | undefined> {
  const clip = await job.clip;
  if (!clip) return undefined;
  if (clip.language) ctx = { ...ctx, settings: { ...ctx.settings, language: clip.language } };
  const silent = checkClip(ctx, clip);
  if (silent) return silent;
  const target = await within(ctx, { name: "window", ms: STAGE_MS, fallback: undefined }, () => job.target);
  const mode = withAppTone(withDefaultStyle(resolveMode(ctx.settings.modes, target?.exe, target?.site), ctx.settings), ctx.settings.appTones, target?.exe, target?.site);
  const eff = applyMode(ctx.settings, mode);
  const prompt = ctx.settings.prompt ? buildPrompt(usableTerms(eff.terms, target?.exe)).text : "";
  const live = !job.restored && (!clip.replayed || job.again === true);
  const got = await transcribe(ctx, clip, { prompt, layout: target?.layout, ...(live && { live }) });
  if (!("heard" in got)) return got;
  const { transcribeMs } = got;
  // The engine names the language it was really told: not the take's own when the model changed to one that lacks it.
  const heard = got.heard;
  const said = job.raw ? heard.text.trim() : cleanUp(heard, eff, { language: ctx.settings.language, exe: target?.exe });
  logTake(ctx, { clip, heard: heard.text, transcribeMs });
  if (!said) return { notice: { kind: "no-speech" } };
  const polished: Polished = job.raw ? { text: said } : await polish(ctx, eff, { said, exe: target?.exe });
  if (job.print) return printed(ctx, job, { clip, heard, ...polished });
  ctx.inserting();
  return insert(ctx, job, { clip, heard, ...polished, transcribeMs, droppedMs: heard.droppedMs, settings: eff });
}

/** Why a job that was meant to print produced no text. */
export function failureOf(outcome: Outcome | undefined): CaptureResult {
  if (outcome && "error" in outcome) return { ok: false, code: outcome.error };
  if (outcome?.notice.kind === "cancelled") return { ok: false, code: "cancelled" };
  return { ok: false, code: outcome ? "no-speech" : "mic-failed" };
}

/** Types the newest non-empty history entry into the window in front. The history write after a paste is awaited by the caller first (`Dictation.flush`), so it is never older text. */
export async function pasteLast(ctx: Pick<Context, "deps" | "history" | "settings">, id?: string): Promise<"pasted" | "copied" | "empty" | "failed"> {
  const entry = (await ctx.history.list()).find((e) => e.text.trim() && (id === undefined || e.id === id));
  if (!entry) return "empty";
  const current = await foreground(ctx.deps.inserter, ctx.deps.log);
  const plan = planPaste({ target: current, current, settings: ctx.settings, interrupted: false });
  if (plan.method === "refuse") return "failed";
  try {
    if (!(await ctx.deps.inserter.insert({ text: entry.text, plan })).ok) return "failed";
  } catch {
    return "failed";
  }
  return plan.method === "copy" ? "copied" : "pasted";
}
