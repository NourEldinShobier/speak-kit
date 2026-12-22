import { useEffect, useRef, useState } from "react";
import { playAudio } from "../../ui";
import { meetings } from "./api";
import { useRecording } from "./useMeeting";

const CHUNK_SEC = 30;

/** Plays the kept audio (both sides mixed) a chunk at a time, so hours never sit in memory. */
export function useMeetingAudio(id: string) {
  const [playing, setPlaying] = useState(false);
  /** Grows with every play and stop: a chunk that arrives for an older run is dropped. */
  const run = useRef(0);
  const halt = useRef<() => void>(undefined);
  function stop() {
    run.current++;
    halt.current?.();
    halt.current = undefined;
    setPlaying(false);
  }
  async function from(sec: number, mine: number) {
    const pcm = await meetings().audioChunk(id, sec);
    if (run.current !== mine) return;
    if (!pcm) return stop();
    halt.current = playAudio({ sampleRate: 16_000, chunks: [pcm] }, () => void from(sec + CHUNK_SEC, mine));
  }
  const recording = useRecording();
  useEffect(() => {
    if (recording) stop();
  }, [recording]);
  function play() {
    stop();
    if (recording) return;
    setPlaying(true);
    void from(0, run.current);
  }
  useEffect(
    () => () => {
      run.current++;
      halt.current?.();
    },
    [],
  );
  return { playing, play, stop };
}
