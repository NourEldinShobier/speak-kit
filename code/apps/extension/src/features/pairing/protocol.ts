import { ignore } from "../../shared/ignore";
import { DEFAULT_PORT, DEV_PORT } from "@speakkit/protocol";
import * as v from "valibot";

/**
 * Loopback pairing contract with the desktop app (M11 side implements it):
 * `POST http://127.0.0.1:<port>/pair/request` with no body and no auth. The app answers 200 `{ port, token }` only
 * while its "Pair a browser" window is open or the user approved the request in the app, 403 `{ error: "declined" }`
 * when the user said no, 409 `{ error: "not-pairing" }` when no approval is pending. Anything else is "unavailable".
 */
export const PairReply = v.object({
  port: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535)),
  token: v.pipe(v.string(), v.minLength(1), v.maxLength(256)),
});
export type PairReply = v.InferOutput<typeof PairReply>;

/** Why loopback pairing did not give a token; the UI maps each to a fallback state. */
export type PairOutcome = { tag: "paired"; pairing: PairReply } | { tag: "declined" } | { tag: "not-pairing" } | { tag: "unavailable" } | { tag: "bad-reply" };

export const PAIR_PATH = "/pair/request";

/** `requestLoopbackPairing` on the saved port first, then the installed app's and the dev app's, until one answers (anything but "unavailable"). */
export async function requestLoopbackPairingAny(saved: number, fetcher: typeof fetch = fetch, timeoutMs = 2500): Promise<PairOutcome> {
  let last: PairOutcome = { tag: "unavailable" };
  for (const port of new Set([saved, DEFAULT_PORT, DEV_PORT])) {
    const o = await requestLoopbackPairing(port, fetcher, timeoutMs);
    // "not-pairing": that app is up but not waiting for a pairing, so another copy (installed and dev side by side) may be: keep asking.
    if (o.tag !== "unavailable" && o.tag !== "not-pairing") return o;
    if (o.tag === "not-pairing") last = o;
  }
  return last;
}

/** Asks the desktop app on loopback for a pairing; never throws: a closed port is `unavailable`. */
export async function requestLoopbackPairing(port = DEFAULT_PORT, fetcher: typeof fetch = fetch, timeoutMs = 2500): Promise<PairOutcome> {
  let r: Response;
  try {
    r = await fetcher(`http://127.0.0.1:${port}${PAIR_PATH}`, { method: "POST", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { tag: "unavailable" }; // app not running, or the request timed out: the manual-pairing fallback applies
  }
  if (r.status === 403) return { tag: "declined" };
  if (r.status === 409) return { tag: "not-pairing" };
  if (!r.ok) return { tag: "unavailable" };
  const p = v.safeParse(PairReply, await r.json().catch(ignore));
  return p.success ? { tag: "paired", pairing: p.output } : { tag: "bad-reply" };
}
