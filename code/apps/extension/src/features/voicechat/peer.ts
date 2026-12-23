import { ignore } from "../../shared/ignore";
import { LinkFailure } from "./link-types";

export const CONNECT_TIMEOUT_MS = 15_000;
const DISCONNECT_GRACE_MS = 4000;
const ICE_WAIT_MS = 3000;
/** How long the provider has to confirm a goodbye on the data channel before the connection closes. */
const GOODBYE_MS = 500;

const rms = (a: AnalyserNode, buf: Uint8Array<ArrayBuffer>) => {
  a.getByteTimeDomainData(buf);
  let sum = 0;
  for (const b of buf) sum += ((b - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
};

const parse = (data: unknown): object | undefined => {
  try {
    const e: unknown = JSON.parse(String(data));
    return e && typeof e === "object" ? e : undefined;
  } catch {
    return undefined; // not JSON: ignore
  }
};

/** The last event of this side, and how to tell the provider's answer that the session is over. */
export interface Goodbye {
  say: object;
  ends(e: object): boolean;
}

export interface PeerOptions {
  stream: MediaStream;
  /** the name of the data channel, fixed by the provider */
  label: string;
  /** a JSON object that arrived on the data channel */
  onEvent(e: object): void;
  /** the connection is gone (not called after close()) */
  onLost(): void;
}

/** One WebRTC connection with a model: the microphone out, its voice in, and a data channel for events. Knows nothing of a provider. */
export class Peer {
  private pc = new RTCPeerConnection();
  private dc: RTCDataChannel;
  private audio = new Audio();
  private ctx = new AudioContext();
  private micLevel: AnalyserNode;
  private outLevel: AnalyserNode;
  private buf = new Uint8Array(new ArrayBuffer(512));
  private closed = false;
  private grace: ReturnType<typeof setTimeout> | undefined;
  private readonly o: PeerOptions;

  constructor(o: PeerOptions) {
    this.o = o;
    this.micLevel = this.analyser(o.stream);
    this.outLevel = this.ctx.createAnalyser();
    this.outLevel.fftSize = 512;
    this.audio.autoplay = true;
    this.pc.ontrack = (e) => {
      const remote = e.streams[0] ?? new MediaStream([e.track]);
      this.audio.srcObject = remote;
      this.ctx.createMediaStreamSource(remote).connect(this.outLevel);
    };
    for (const t of o.stream.getAudioTracks()) this.pc.addTrack(t, o.stream);
    this.dc = this.pc.createDataChannel(o.label);
    this.dc.onmessage = (m) => this.onMessage(m.data);
    this.dc.onclose = () => this.lost();
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      clearTimeout(this.grace);
      if (s === "failed" || s === "closed") this.lost();
      else if (s === "disconnected") this.grace = setTimeout(() => this.lost(), DISCONNECT_GRACE_MS);
    };
  }

  private analyser(s: MediaStream) {
    const a = this.ctx.createAnalyser();
    a.fftSize = 512;
    this.ctx.createMediaStreamSource(s).connect(a);
    return a;
  }

  private onMessage(data: unknown) {
    const e = parse(data);
    if (e) this.o.onEvent(e);
  }

  private lost() {
    if (this.closed) return;
    void this.close();
    this.o.onLost();
  }

  /** Resolves once the data channel is open; "offline" when that takes too long. Ask before the offer. */
  opened(): Promise<void> {
    const open = new Promise<void>((res, rej) => {
      this.dc.onopen = () => res();
      setTimeout(() => rej(new LinkFailure("offline")), CONNECT_TIMEOUT_MS);
    });
    open.catch(ignore); // a failure before it is awaited is reported by the step that failed
    return open;
  }

  /** The offer for the microphone. `gathered`: with its network addresses, for a provider that takes the offer once (what is there after 3 s is sent). */
  async offer(gathered = false): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    if (gathered && this.pc.iceGatheringState !== "complete")
      await new Promise<void>((res) => {
        const timer = setTimeout(res, ICE_WAIT_MS);
        this.pc.onicegatheringstatechange = () => {
          if (this.pc.iceGatheringState !== "complete") return;
          clearTimeout(timer);
          res();
        };
      });
    return this.pc.localDescription?.sdp ?? "";
  }

  answer = (sdp: string) => this.pc.setRemoteDescription({ type: "answer", sdp });

  /** Starts the sound meters (a new audio context may be suspended). */
  listen() {
    void this.ctx.resume().catch(ignore);
  }

  get ready() {
    return this.dc.readyState === "open";
  }

  /** Sends one client event. False when the channel is not open or refuses it. */
  sendEvent(ev: object): boolean {
    if (!this.ready) return false;
    try {
      this.dc.send(JSON.stringify(ev));
      return true;
    } catch {
      return false;
    }
  }

  /** Mute and idle switch the microphone off: the track is disabled and detached from the connection, so no audio packets leave the page. */
  send(on: boolean) {
    for (const t of this.o.stream.getAudioTracks()) t.enabled = on;
    this.attach(on);
  }
  private attach(on: boolean) {
    for (const s of this.pc.getSenders()) if (s.track?.kind === "audio" || !s.track) void s.replaceTrack(on ? (this.o.stream.getAudioTracks()[0] ?? null) : null).catch(ignore);
  }

  async bytesSent(): Promise<number> {
    let n = 0;
    for (const s of (await this.pc.getStats()).values()) if (s.type === "outbound-rtp" && s.kind === "audio") n += s.bytesSent as number;
    return n;
  }

  level(which: "mic" | "out"): number {
    return rms(which === "mic" ? this.micLevel : this.outLevel, this.buf);
  }

  deafen(on: boolean) {
    this.audio.muted = on;
  }

  /** Closes the connection and the audio plumbing. Does not stop the microphone stream. With `goodbye` it is sent first, and the connection closes when the provider confirms it or a moment later; nothing is heard or recorded in between. Resolves once the connection is closed. */
  async close(goodbye?: Goodbye): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.grace);
    this.dc.onclose = this.dc.onmessage = this.pc.onconnectionstatechange = null;
    this.audio.srcObject = null;
    void this.ctx.close().catch(ignore);
    if (goodbye && this.sendEvent(goodbye.say)) {
      this.attach(false);
      await new Promise<void>((res) => {
        const timer = setTimeout(res, GOODBYE_MS);
        const over = () => (clearTimeout(timer), res());
        this.dc.onclose = over;
        this.dc.onmessage = (m) => {
          const e = parse(m.data);
          if (e && goodbye.ends(e)) over();
        };
      });
      this.dc.onclose = this.dc.onmessage = null;
    }
    this.dc.close();
    this.pc.close();
  }
}
