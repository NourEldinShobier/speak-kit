/** What main tells the renderer so it can open a system dialog (K3, K4, K6, K10). Bytes are raw; the renderer formats them. */
export type SystemDialogEvent =
  | { kind: "disk-full"; modelId: string; model: string; needBytes: number; freeBytes: number; drive: string }
  | { kind: "model-checksum"; modelId: string; model: string; expected: string | null; got: string | null }
  | { kind: "mic-blocked" }
  | { kind: "model-repair-progress"; modelId: string; model: string; doneBytes: number; totalBytes: number; secondsLeft: number | null; state: "running" | "done" | "failed" };
