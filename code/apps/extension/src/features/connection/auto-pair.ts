import { useEffect, useRef } from "react";
import * as v from "valibot";
import type { HealthResult } from "../../shared/client";
import { ignore } from "../../shared/ignore";
import { connState } from "./hooks";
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
export async function autoPair(rejected: boolean, file: () => Promise<unknown>, deps: PairStore = storage): Promise<boolean> {
  try {
    const cur = await deps.saved();
    if (cur.token && !rejected) return false;
    const f = v.safeParse(PairingFile, await file());
    if (!f.success || (f.output.token === cur.token && f.output.port === cur.port)) return false;
    await deps.save(f.output);
    return true;
  } catch {
    return false;
  }
}

/** The parsed pairing.json from the extension's own package; undefined when it is missing (a store install has none). */
export const readPairingFile = () => fetch("/pairing.json").then((r) => (r.ok ? r.json() : undefined), ignore);

/** Pairs from the file, then runs the connection check once more when something new was stored. */
export async function pairThenCheck(rejected: boolean, check: () => Promise<unknown>, io?: { file: () => Promise<unknown>; store: PairStore }): Promise<boolean> {
  const paired = await autoPair(rejected, io?.file ?? readPairingFile, io?.store);
  if (paired) await check();
  return paired;
}

/** The popup's "I already installed it" / "Check again": pair from the file when there is no token yet (only the options page did that before, so the popup stayed on the install view), then check the connection. True when the app answers. */
export async function recheckConnection(check: () => Promise<{ ok: boolean }>, io?: { file: () => Promise<unknown>; store: PairStore }): Promise<boolean> {
  await autoPair(false, io?.file ?? readPairingFile, io?.store);
  return (await check()).ok;
}

/** Options page: no token yet, or the app rejected it: read the desktop app's pairing file once per state, then check again. */
export function usePairing(health: HealthResult | null, check: () => Promise<unknown>): void {
  const tried = useRef("");
  useEffect(() => {
    if (!health) return;
    const state = connState(health) === "token" ? "rejected" : "other";
    if (tried.current === state) return;
    tried.current = state;
    void pairThenCheck(state === "rejected", check);
  }, [health, check]);
}
