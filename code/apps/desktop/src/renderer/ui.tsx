import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppState, PreviewAudio } from "../shared/ipc";
import { toDesktopError } from "../shared/errors";
import { errorText } from "./error-text";

declare global {
  interface Window {
    speakkit: import("../shared/ipc").Api;
  }
}
export const api = window.speakkit;

export function useAppState(): AppState | null {
  const [s, setS] = useState<AppState | null>(null);
  useEffect(() => {
    api.state().then(setS);
    return api.onState((n) => setS({ ...n }));
  }, []);
  return s;
}

/** True while the window is shown. Hidden means: no polling, animations paused (main stops its health timer too). */
export function useVisible(): boolean {
  const [vis, setVis] = useState(!document.hidden);
  useEffect(() => {
    const f = () => {
      setVis(!document.hidden);
      if (document.hidden) document.documentElement.setAttribute("data-hidden", "");
      else document.documentElement.removeAttribute("data-hidden");
    };
    f();
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  return vis;
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`;
}

/** The play button of the mini player: replay when finished, pause while it speaks, else play. */
export function playButton(status: string): { name: "refresh" | "player-pause" | "player-play"; label: string } {
  if (status === "finished") return { name: "refresh", label: "Read again" };
  if (status === "playing" || status === "preparing") return { name: "player-pause", label: "Pause" };
  return { name: "player-play", label: "Play" };
}

/** Pages stacked under another page (Settings) set this so only the first keeps the h1. */
export const SubPage = createContext(false);

export function Page({ title, lead, wide, action, children }: { title: string; lead?: ReactNode; wide?: boolean; action?: ReactNode; children: ReactNode }) {
  const H = useContext(SubPage) ? "h2" : "h1";
  const head = (
    <div className="sk-page__head">
      <H>{title}</H>
      {lead ? <p>{lead}</p> : null}
    </div>
  );
  return (
    <div className={`sk-page ${wide ? "sk-page--wide" : ""}`}>
      {action ? (
        <div className="sk-page__bar">
          {head}
          {action}
        </div>
      ) : (
        head
      )}
      {children}
    </div>
  );
}

// Audio preview: one cached AudioContext, chunks scheduled back to back.
let ctx: AudioContext | null = null;
export function playAudio(a: PreviewAudio, onEnd: () => void): () => void {
  ctx ??= new AudioContext({ sampleRate: a.sampleRate });
  if (ctx.state === "suspended") void ctx.resume();
  let t = ctx.currentTime + 0.05;
  const nodes: AudioBufferSourceNode[] = [];
  for (const pcm of a.chunks) {
    const buf = ctx.createBuffer(1, pcm.length, a.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i]! / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(t);
    t += buf.duration;
    nodes.push(src);
  }
  const last = nodes.at(-1);
  if (!last) queueMicrotask(onEnd);
  else
    last.onended = () => {
      onEnd();
      // Release the audio device when nothing plays (idle cost).
      void ctx?.suspend();
    };
  return () => {
    for (const n of nodes) {
      n.onended = null;
      try {
        n.stop();
      } catch {
        /* not started */
      }
    }
    onEnd();
    void ctx?.suspend();
  };
}

/** The sentence for anything a call to main threw. */
export const cleanError = (e: unknown) => errorText(toDesktopError(e));

/** Preview player: at most one reading plays at a time; returns the playing key. */
export function usePreview(speed = 1) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const gen = useRef(0);
  useEffect(() => () => stop.current?.(), []);
  const halt = () => {
    gen.current++;
    stop.current?.();
    stop.current = null;
    setPlaying(null);
  };
  const toggle = async (voice: string, text: string, key = voice) => {
    const was = playing;
    halt();
    if (was === key) return;
    const mine = gen.current;
    setError(null);
    setPlaying(key);
    try {
      const audio = await api.preview(voice, text, speed);
      if (mine !== gen.current) return;
      stop.current = playAudio(audio, () => setPlaying((p) => (p === key ? null : p)));
    } catch (e) {
      if (mine !== gen.current) return;
      setPlaying(null);
      setError(cleanError(e));
    }
  };
  return { playing, error, toggle, halt };
}
