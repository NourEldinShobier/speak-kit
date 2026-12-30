import { MEETING_RATE, type FromPage, type MeetingTrack, type ToPage } from "../../../shared/meetings/contract";
import { createTrackKeeper, type OpenTrack } from "./track-keeper";

/**
 * The page of the hidden meeting window. Both sources feed one worklet node in one AudioContext, so the two tracks are cut from the same clock: a source
 * that is gone simply reads as silence until it is connected again. Nothing is kept here; every 100 ms block goes to main. Processing is off.
 */
const BLOCK = 1600;
const TRACKS: readonly MeetingTrack[] = ["you", "others"];

const WORKLET = `class MeetingTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.at = 0; this.n = 0; this.done = false;
    this.fresh();
    this.port.onmessage = () => { this.done = true; this.flush(); this.port.postMessage(null); };
  }
  fresh() { this.you = new Float32Array(${BLOCK}); this.others = new Float32Array(${BLOCK}); }
  flush() {
    if (!this.n) return;
    const you = this.you.slice(0, this.n), others = this.others.slice(0, this.n);
    this.port.postMessage({ at: this.at, you, others }, [you.buffer, others.buffer]);
    this.at += this.n; this.n = 0;
  }
  process(inputs) {
    if (this.done) return false;
    const a = inputs[0][0], b = inputs[1][0];
    for (let i = 0; i < 128; i++) {
      this.you[this.n] = a ? a[i] : 0;
      this.others[this.n] = b ? b[i] : 0;
      if (++this.n === ${BLOCK}) this.flush();
    }
    return true;
  }
}
registerProcessor("meeting-tap", MeetingTap);`;

interface Bridge {
  onCommand(cb: (c: ToPage) => void): void;
  send(m: FromPage): void;
}
declare global {
  interface Window {
    speakkitMeeting: Bridge;
  }
}
const bridge = window.speakkitMeeting;
const OFF = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

type Defaults = Partial<Record<MeetingTrack, string | undefined>>;

let ctx: AudioContext | undefined;
let tap: AudioWorkletNode | undefined;
let keepers: ReturnType<typeof createTrackKeeper>[] = [];
let flushed: (() => void) | undefined;
/** The default device per track, to notice a change that does not end the track. */
let defaults: Defaults = {};

async function connect(track: MeetingTrack): Promise<OpenTrack> {
  const stream = track === "you" ? await navigator.mediaDevices.getUserMedia({ audio: { ...OFF, channelCount: 1 } }) : await navigator.mediaDevices.getDisplayMedia({ video: false, audio: OFF });
  const [audio] = stream.getAudioTracks();
  if (!audio || audio.readyState === "ended" || !ctx || !tap) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("no audio");
  }
  const node = ctx.createMediaStreamSource(stream);
  node.connect(tap, 0, TRACKS.indexOf(track));
  return {
    onEnded: (cb) => audio.addEventListener("ended", cb),
    close() {
      node.disconnect();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

let wanted: readonly MeetingTrack[] = TRACKS;

/** The device names behind the two sides, for the meters. */
const names = (d: Defaults) => Object.fromEntries(wanted.map((t) => [t, d[t]?.split("|")[1]?.replace(/^Default - /, "") ?? ""]));

async function defaultDevices(): Promise<Defaults> {
  const all = await navigator.mediaDevices.enumerateDevices();
  const of = (kind: MediaDeviceKind) => {
    const d = all.find((x) => x.kind === kind && x.deviceId === "default");
    return d && `${d.groupId}|${d.label}`;
  };
  return { you: of("audioinput"), others: of("audiooutput") };
}

async function onDeviceChange(): Promise<void> {
  const now = await defaultDevices();
  TRACKS.forEach((t, i) => keepers[i] && wanted.includes(t) && now[t] !== defaults[t] && void keepers[i]?.reopen());
  defaults = now;
}

async function open(only?: MeetingTrack): Promise<Extract<FromPage, { type: "opened" }>["error"]> {
  try {
    // No output device behind the context: a headset that is unplugged cannot stop the clock.
    ctx = new AudioContext({ sampleRate: MEETING_RATE, sinkId: { type: "none" } } as AudioContextOptions);
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    tap = new AudioWorkletNode(ctx, "meeting-tap", { numberOfInputs: 2, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
    tap.port.onmessage = (e: MessageEvent<{ at: number; you: Float32Array; others: Float32Array } | null>) => {
      if (e.data) bridge.send({ type: "block", ...e.data });
      else flushed?.();
    };
    tap.connect(ctx.destination); // pulls the node; its output is never written, so silent
    keepers = TRACKS.map((track) => createTrackKeeper({ open: () => connect(track), onStatus: (status) => bridge.send({ type: "track", track, status }) }));
  } catch {
    return "recorder-window";
  }
  try {
    if (only !== "you") await keepers[1]!.start();
  } catch {
    return "system-audio";
  }
  try {
    if (only !== "others") await keepers[0]!.start();
  } catch (e) {
    return (e as Error).name === "NotAllowedError" ? "mic-denied" : "mic-missing";
  }
  await ctx.resume();
  defaults = await defaultDevices();
  navigator.mediaDevices.addEventListener("devicechange", () => void onDeviceChange());
  return undefined;
}

async function close(): Promise<void> {
  if (tap && ctx?.state === "running") {
    await new Promise<void>((resolve) => {
      flushed = resolve;
      setTimeout(resolve, 1000);
      tap!.port.postMessage("flush");
    });
  }
  keepers.forEach((k) => k.stop());
  await ctx?.close();
}

bridge.onCommand((c) => {
  void (async () => {
    if (c.type === "open") {
      wanted = c.only ? [c.only] : TRACKS;
      const error = await open(c.only);
      bridge.send(error ? { type: "opened", error } : { type: "opened", devices: names(defaults) });
    } else {
      await close();
      bridge.send({ type: "closed" });
    }
  })();
});
bridge.send({ type: "ready" });
