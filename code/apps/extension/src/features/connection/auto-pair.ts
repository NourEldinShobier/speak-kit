import { useEffect, useRef, useState } from "react";
import * as v from "valibot";
import type { HealthResult } from "../../shared/client";
import { ignore } from "../../shared/ignore";
import { connState } from "./hooks";
import { requestLoopbackPairingAny, type PairOutcome } from "../pairing";
import { getPort, getToken, savePairing } from "../settings";

/** pairing.json, which the desktop app keeps in the unpacked extension folder. */
export const PairingFile = v.object({
  port: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535)),
  token: v.pipe(v.string(), v.minLength(1), v.maxLength(256)),
});
export type Pairing = v.InferOutput<typeof PairingFile>;

export interface PairStore {
  saved: () => Promise<{ token: string; port: number }>;
  save: (p: Pairing) => Promise<void>;
}

const storage: PairStore = {
  saved: async () => ({ token: await getToken(), port: await getPort() }),
  save: (p) => savePairing(p.token, p.port),
};

/** Stores the token and port from pairing.json (`file` returns its parsed JSON, undefined when missing: a store install has none, so that is silent). A saved token stays unless the app rejected it (`rejected`). True when something new was stored, so the caller checks the connection once more. */
export async function autoPair(rejected: boolean, file: (staleToken?: string) => Promise<unknown>, deps: PairStore = storage): Promise<boolean> {
  try {
    const cur = await deps.saved();
    if (cur.token && !rejected) return false;
    const f = v.safeParse(PairingFile, await file(rejected ? cur.token : undefined));
    if (!f.success || (f.output.token === cur.token && f.output.port === cur.port)) return false;
    await deps.save(f.output);
    return true;
  } catch {
    return false;
  }
}

/** The parsed pairing.json from the extension's own package; undefined when it is missing or not JSON (a store install has none). */
export const readPairingFile = () => fetch("/pairing.json").then((r) => (r.ok ? r.json().catch(() => undefined) : undefined), ignore);

const AUTO_RETRY_MS = 30_000;
let lastLoopbackAt = 0;

/** Why the last loopback attempt gave no pairing; the options card shows it as the fallback reason. */
export type PairFailure = Exclude<PairOutcome["tag"], "paired">;

/**
 * pairing.json first (unpacked install), then the desktop app on loopback (no code typing). The file is skipped when it is
 * invalid or holds the token the app already rejected (`staleToken`). Automatic callers wait AUTO_RETRY_MS between loopback
 * requests so an approval prompt in the app is not repeated; `force` (a user click) always asks, with a short timeout.
 * undefined when nothing answers, so the manual token stays the fallback; `onFail` receives the reason.
 */
export async function readPairing(opts: { staleToken?: string | undefined; force?: boolean; onFail?: ((f: PairFailure) => void) | undefined } = {}): Promise<unknown> {
  const f = await readPairingFile();
  const parsed = v.safeParse(PairingFile, f);
  if (parsed.success && parsed.output.token !== opts.staleToken) return f;
  const now = Date.now();
  if (!opts.force && now - lastLoopbackAt < AUTO_RETRY_MS) return undefined;
  lastLoopbackAt = now;
  const o = await requestLoopbackPairingAny(await getPort(), fetch, opts.force ? 800 : 2500);
  if (o.tag === "paired") return o.pairing;
  opts.onFail?.(o.tag);
  return undefined;
}

/** Where a pairing is read from and kept (the defaults when left out), and who hears why the loopback attempt failed. */
interface PairIo {
  file?: (staleToken?: string) => Promise<unknown>;
  store?: PairStore;
  onFail?: (f: PairFailure) => void;
}

/** Pairs from the file, then runs the connection check once more when something new was stored. */
export async function pairThenCheck(rejected: boolean, check: () => Promise<unknown>, io: PairIo = {}): Promise<boolean> {
  const paired = await autoPair(rejected, io.file ?? ((t) => readPairing({ staleToken: t, onFail: io.onFail })), io.store);
  if (paired) await check();
  return paired;
}

/** The popup's "I already installed it" / "Check again": pair from the file when there is no token yet (only the options page did that before, so the popup stayed on the install view), then check the connection. True when the app answers. */
export async function recheckConnection(check: () => Promise<{ ok: boolean }>, io?: { file: (staleToken?: string) => Promise<unknown>; store: PairStore }): Promise<boolean> {
  await autoPair(false, io?.file ?? ((t) => readPairing({ staleToken: t, force: true })), io?.store);
  return (await check()).ok;
}

/** Options page: no token yet, or the app rejected it: read the desktop app's pairing file once per state, then check again. */
export function usePairing(health: HealthResult | null, check: () => Promise<unknown>): PairFailure | null {
  const tried = useRef("");
  const [fail, setFail] = useState<PairFailure | null>(null);
  useEffect(() => {
    if (!health) return;
    const state = connState(health) === "token" ? "rejected" : "other";
    if (tried.current === state) return;
    tried.current = state;
    void pairThenCheck(state === "rejected", check, { onFail: setFail });
  }, [health, check]);
  return fail;
}
