import type { ReaderCommand, ReaderState } from "../shared/reader";

/** The slice of navigator.mediaSession the page uses (a fake stands in for tests). */
export interface SessionLike {
  metadata: unknown;
  playbackState: "none" | "paused" | "playing";
  setActionHandler(action: string, handler: (() => void) | null): void;
}

const APP = "Speak Kit";

function playbackState(status: ReaderState["status"]): SessionLike["playbackState"] {
  if (status === "playing" || status === "preparing") return "playing";
  return status === "paused" || status === "finished" ? "paused" : "none";
}

/** What the Windows media controls show for a reading: the text it starts with, the app, and whether it is playing. */
export function showReading(session: SessionLike, r: Pick<ReaderState, "status" | "title">, metadata: (m: { title: string; artist: string; album: string }) => unknown): void {
  session.metadata = r.status === "idle" ? null : metadata({ title: r.title || APP, artist: APP, album: APP });
  session.playbackState = playbackState(r.status);
}

/** Play, pause, stop and the previous and next keys drive the reading; next and previous are sentences. */
export function bindMediaKeys(session: SessionLike, send: (c: ReaderCommand) => void, status: () => ReaderState["status"]): void {
  session.setActionHandler("play", () => send({ type: status() === "finished" ? "replay" : "resume" }));
  session.setActionHandler("pause", () => send({ type: "pause" }));
  session.setActionHandler("stop", () => send({ type: "stop" }));
  session.setActionHandler("previoustrack", () => send({ type: "step", by: -1 }));
  session.setActionHandler("nexttrack", () => send({ type: "step", by: 1 }));
}
