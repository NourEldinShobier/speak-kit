import type { VoiceEvent } from "./machine";

/** Loudness (0 to 1) that starts and ends "speaking", and for how long. A starting point: only a real call can tune them. */
const START = { level: 0.04, ms: 140 };
const STOP = { level: 0.02, ms: 600 };
/** The person has stopped when no words of theirs arrived for this long. */
const WORDS_MS = 800;
/** A remark the model does not answer must not leave "thinking" on the bar. */
const NO_ANSWER_MS = 10_000;

/**
 * Who is talking, for the providers whose events do not say it: the person from the transcript of their words, the model from the loudness of its voice.
 * The person can talk over the model, so both can be true; the bar then shows the person, and the model again when they stop.
 */
export class Activity {
  private hearing = false;
  private speaking = false;
  private lastWords = 0;
  private since: number | undefined;
  private waiting: number | undefined;
  private readonly emit: (e: VoiceEvent) => void;
  constructor(emit: (e: VoiceEvent) => void) {
    this.emit = emit;
  }

  /** Words of the person arrived, or the model reports that they interrupted it. */
  heard(now = Date.now()) {
    this.lastWords = now;
    this.waiting = undefined;
    if (this.hearing) return;
    this.hearing = true;
    this.emit({ t: "speech-start" });
  }

  /** Call often with the loudness of the model's voice. */
  tick(level: number, now = Date.now()) {
    const turning = this.speaking ? level < STOP.level : level > START.level;
    this.since = turning ? (this.since ?? now) : undefined;
    if (this.since !== undefined && now - this.since >= (this.speaking ? STOP : START).ms) {
      this.since = undefined;
      if (this.speaking) this.fellSilent();
      else this.spoke();
    }
    if (this.hearing && now - this.lastWords >= WORDS_MS) this.stopped(now);
    if (this.waiting !== undefined && now - this.waiting >= NO_ANSWER_MS) {
      this.waiting = undefined;
      this.emit({ t: "response-done" });
    }
  }

  private spoke() {
    this.speaking = true;
    this.waiting = undefined;
    if (this.hearing) {
      this.hearing = false;
      this.emit({ t: "speech-stop" }); // the state machine goes from listening to speaking only through thinking
    }
    this.emit({ t: "audio-start" });
  }

  private fellSilent() {
    this.speaking = false;
    this.emit({ t: "audio-stop" });
  }

  private stopped(now: number) {
    this.hearing = false;
    this.emit({ t: "speech-stop" });
    if (this.speaking) this.emit({ t: "audio-start" });
    else this.waiting = now;
  }
}
