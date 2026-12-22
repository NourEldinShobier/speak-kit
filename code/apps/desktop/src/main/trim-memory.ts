import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/**
 * Collects the main process's garbage and gives the freed heap back to the system. V8 gets there by itself only after a long idle, and until then
 * a hidden app keeps about twice the heap it uses (some 30 MB of private memory).
 */
export function trimMemory(): void {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as (options: { type: "major"; execution: "sync"; flavor: "last-resort" }) => void;
  gc({ type: "major", execution: "sync", flavor: "last-resort" });
}
