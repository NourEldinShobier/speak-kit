import { useCallback, useEffect, useRef, useState } from "react";
import { meetings } from "./api";
import { startPlayback } from "./meeting-player";
import { useRecording } from "./useMeeting";

export interface Playback {
  playing: boolean;
  /** The place in the recording: moves while playing and stays after Pause. 0 is the start. */
  sec: number;
  /** False without audio, and while a meeting records: it would record this one too. */
  can: boolean;
  /** Plays from a second, or goes on from where it was paused. */
  play(from?: number): void;
  pause(): void;
}

export function usePlayback(id: string, hasAudio: boolean): Playback {
  const [playing, setPlaying] = useState(false);
  const [sec, setSec] = useState(0);
  const at = useRef(0);
  const stop = useRef<() => void>(undefined);
  const recording = useRecording();
  const can = hasAudio && !recording;
  const pause = useCallback(() => {
    stop.current?.();
    stop.current = undefined;
    setPlaying(false);
  }, []);
  const play = useCallback(
    (from = at.current) => {
      stop.current?.();
      const moved = (to: number) => {
        at.current = to;
        setSec(to);
      };
      moved(from);
      setPlaying(true);
      stop.current = startPlayback(from, {
        chunk: (start) => meetings().audioChunk(id, start),
        onTime: moved,
        onEnd: () => {
          moved(0);
          pause();
        },
      });
    },
    [id, pause],
  );
  useEffect(() => {
    if (!can) pause();
  }, [can, pause]);
  useEffect(() => () => stop.current?.(), []);
  return { playing, sec, can, play, pause };
}
