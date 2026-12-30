import { createReadStream, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_VOICE, SAMPLE_RATE, type Voice } from "@speakkit/protocol";
import { assertModelsWritable, isMarkedReadOnly } from "./stt/read-only";
import { splitLong } from "./split";
import { KOKORO_VOICES } from "./voices";
import { processChannel, threadChannel, type Channel } from "./channel";
import { LifecycleEngine, type LifecycleOptions } from "./lifecycle";
import type { SynthOptions, Synthesized } from "./types";
import type { FromWorker, ToWorker, WorkerInit } from "./worker-protocol";

export interface KokoroOptions extends LifecycleOptions {
  /** Model cache root (transformers.js layout: <dir>/<modelId>/...). */
  modelsDir: string;
  modelId?: string;
  dtype?: WorkerInit["dtype"];
  device?: "cpu" | "dml";
  /** onnxruntime intra-op threads. */
  threads?: number;
  /** Run one dummy synthesis while loading so the first real request is fast. Default true. */
  warmup?: boolean;
  /** Override the worker entry (needed when this module is bundled). */
  workerUrl?: URL | string;
  /**
   * Where the model runs. "process" (default): a child process, so unloading returns all memory to the OS.
   * "thread": a worker_thread; terminating one leaks about 2.5 MB of native memory per load/unload cycle.
   */
  isolation?: "process" | "thread";
  /** Max chars per model call; longer sentences are split at clause boundaries. Default 300. */
  maxChunk?: number;
  /** Max chars of the first streamed chunk, kept short so audio starts early. Default 120. */
  firstChunk?: number;
  /** Expected SHA-256 (hex) of the model file. When set, a mismatch of a file of the right size triggers a repair download. */
  sha256?: string;
}

/** The model host is gone and a restart did not bring it back. */
export class KokoroWorkerError extends Error {
  readonly _tag = "KokoroWorkerError";
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "KokoroWorkerError";
  }
}

const sha256Of = (file: string) =>
  new Promise<string>((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("data", (c) => h.update(c))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex")));
  });

/** First chunk is short (time-to-first-audio), the rest use the normal window. */
export function streamChunks(text: string, first: number, max: number): string[] {
  const t = text.trim();
  // Prefer a whole first sentence up to 1.6x the window over a mid-sentence cut.
  const sentence = /^.*?[.!?。！？](?=\s|$)/s.exec(t)?.[0];
  const head = sentence && sentence.length <= first * 1.6 ? sentence : (splitLong(t, first)[0] ?? "");
  return head ? [head, ...splitLong(t.slice(head.length).trim(), max)] : [];
}

const GAP_SAMPLES = Math.round(SAMPLE_RATE * 0.08);

const MODEL_FILE: Record<WorkerInit["dtype"], string> = {
  fp32: "model.onnx",
  fp16: "model_fp16.onnx",
  q8: "model_quantized.onnx",
  uint8: "model_uint8.onnx",
  q4: "model_q4.onnx",
  q4f16: "model_q4f16.onnx",
};
const DEFAULT_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

/** Full size of the default model file; a smaller file is an interrupted download. Other models/dtypes have no known size and only need to exist. */
const KOKORO_UINT8_BYTES = 177_464_632;

/** transformers.js cache layout: <modelsDir>/<modelId>/onnx/<file>. */
function modelPath(o: KokoroOptions): string {
  return join(o.modelsDir, o.modelId ?? DEFAULT_MODEL, "onnx", MODEL_FILE[o.dtype ?? "uint8"]);
}

const expectedBytes = (o: KokoroOptions) => ((o.modelId ?? DEFAULT_MODEL) === DEFAULT_MODEL && (o.dtype ?? "uint8") === "uint8" ? KOKORO_UINT8_BYTES : undefined);

function modelPresent(o: KokoroOptions): boolean {
  try {
    // oxlint-disable-next-line node/no-sync -- startup: decides the initial engine state once, in the constructor
    const { size } = statSync(modelPath(o));
    return size === (expectedBytes(o) ?? size);
  } catch {
    return false;
  }
}

type Resolved = Required<Omit<KokoroOptions, "sha256" | "workerUrl" | "isolation" | keyof LifecycleOptions>> & {
  workerUrl?: URL | string;
  isolation: "process" | "thread";
  sha256?: string;
};

/**
 * Kokoro-82M through onnxruntime-node, running in a worker thread so the caller's event loop never blocks.
 * Lazy: the worker (and the model in RAM) exists only between a load and an unload; see LifecycleEngine.
 * Unloading terminates the worker thread, which returns onnxruntime's memory to the OS.
 */
export class KokoroEngine extends LifecycleEngine {
  #o: Resolved;
  #worker: Channel<ToWorker, FromWorker> | undefined;
  #next = 1;
  #jobs = new Map<number, { resolve: (r: Synthesized | null) => void; reject: (e: Error) => void }>();

  constructor(o: KokoroOptions) {
    super(o, modelPresent(o) ? "unloaded" : "missing");
    this.#o = {
      modelId: DEFAULT_MODEL,
      dtype: "uint8",
      device: "cpu",
      threads: 6,
      warmup: true,
      maxChunk: 300,
      firstChunk: 120,
      isolation: "process",
      ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)),
    } as Resolved;
  }

  voices(): Voice[] {
    return KOKORO_VOICES;
  }

  /** Process id of the model host when isolation is "process" and a model is loaded (for memory measurements). */
  get workerPid(): number | undefined {
    return this.#worker?.pid;
  }

  #channel(): Channel<ToWorker, FromWorker> {
    const o = this.#o;
    const url = o.workerUrl ?? new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url);
    const workerData: WorkerInit = {
      modelsDir: o.modelsDir,
      readOnly: isMarkedReadOnly(o.modelsDir),
      modelId: o.modelId,
      dtype: o.dtype,
      device: o.device,
      threads: o.threads,
      warmup: o.warmup,
      warmupVoice: DEFAULT_VOICE,
    };
    return (o.isolation === "thread" ? threadChannel : processChannel)(url, workerData);
  }

  /** Hands a finished synthesis (result or error message) to the job waiting for it. */
  #settle(m: Extract<FromWorker, { type: "result" | "error" }>): void {
    const j = this.#jobs.get(m.id);
    if (!j) return;
    this.#jobs.delete(m.id);
    if (m.type === "error") j.reject(new Error(m.message));
    else j.resolve(m.cancelled ? null : { pcm: m.pcm!, sampleRate: m.sampleRate! });
  }

  protected async doLoad(): Promise<void> {
    // Repair only on proof: a stat failure says nothing about the file, so it never deletes. A readable file of the wrong size, or with a wrong checksum, is deleted so the loader downloads it again.
    const file = modelPath(this.#o);
    const want = expectedBytes(this.#o);
    let info: Awaited<ReturnType<typeof stat>> | undefined;
    try {
      info = await stat(file);
    } catch {
      // Missing or unreadable: no proof the file is bad, so it stays for the loader to handle.
    }
    if (info) {
      const bad = (want !== undefined && info.size !== want) || (this.#o.sha256 !== undefined && (await sha256Of(file)) !== this.#o.sha256.toLowerCase());
      if (bad) {
        await assertModelsWritable(file);
        await rm(file, { force: true });
      }
    }
    const w = (this.#worker = this.#channel());
    return new Promise<void>((resolve, reject) => {
      let loaded = false;
      const fail = (message: string) => {
        const err = new Error(message);
        for (const j of this.#jobs.values()) j.reject(err);
        this.#jobs.clear();
        if (this.#worker === w) this.#worker = undefined;
        void w.terminate();
        if (loaded) this.markUnloaded(message);
        else reject(err);
      };
      w.on("message", (m: FromWorker) => {
        if (m.type === "fatal") return fail(m.message);
        if (m.type !== "status") return this.#settle(m);
        if (m.state !== "ready") return this.report({ state: m.state, ...(m.progress !== undefined && { progress: m.progress }), ...(m.detail !== undefined && { detail: m.detail }) });
        loaded = true;
        resolve();
      });
      w.on("error", (e: Error) => fail(e.message));
      w.on("exit", (code) => {
        if (this.#worker === w && code !== 0) fail(`worker exited with code ${code}`);
        else if (!loaded) reject(new Error("worker terminated"));
      });
    });
  }

  protected async doUnload(): Promise<void> {
    const w = this.#worker;
    this.#worker = undefined;
    for (const j of this.#jobs.values()) j.reject(new Error("engine unloaded"));
    this.#jobs.clear();
    if (w) await w.terminate();
  }

  async #job(text: string, o: SynthOptions): Promise<Synthesized> {
    // The host died between the ready check and now: restart once, but only from "unloaded" so a tripped crash-loop guard stays tripped.
    if (!this.#worker && this.status().state === "unloaded") {
      await this.start().catch((cause) => {
        throw new KokoroWorkerError("model host failed to restart", { cause });
      });
    }
    const w = this.#worker;
    if (!w) throw new KokoroWorkerError("model host is not running after a restart");
    const { voice, speed, signal } = o;
    signal?.throwIfAborted();
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!this.#jobs.delete(id)) return;
        w.post({ type: "cancel", id });
        reject(signal!.reason);
      };
      this.#jobs.set(id, {
        resolve: (r) => {
          signal?.removeEventListener("abort", onAbort);
          if (r) resolve(r);
          else reject(signal?.reason ?? new Error("cancelled"));
        },
        reject: (e) => {
          signal?.removeEventListener("abort", onAbort);
          reject(e);
        },
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      w.post({ type: "synth", id, text, voice, speed });
    });
  }

  protected override async *doSynthesizeStream(text: string, opts: SynthOptions): AsyncGenerator<Synthesized> {
    const { voice, signal } = opts;
    if (!KOKORO_VOICES.some((v) => v.id === voice)) throw new Error(`unknown voice "${voice}"`);
    let first = true;
    for (const p of streamChunks(text, this.#o.firstChunk, this.#o.maxChunk)) {
      signal?.throwIfAborted();
      const { pcm } = await this.#job(p, opts);
      yield { pcm: first ? pcm : concat([new Int16Array(GAP_SAMPLES), pcm]), sampleRate: SAMPLE_RATE };
      first = false;
    }
  }

  protected async doSynthesize(text: string, opts: SynthOptions): Promise<Synthesized> {
    const parts: Int16Array[] = [];
    for await (const c of this.doSynthesizeStream(text, opts)) parts.push(c.pcm);
    return { pcm: concat(parts), sampleRate: SAMPLE_RATE };
  }
}

function concat(parts: Int16Array[]): Int16Array {
  if (parts.length === 1) return parts[0]!;
  const pcm = new Int16Array(parts.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of parts) {
    pcm.set(a, at);
    at += a.length;
  }
  return pcm;
}
