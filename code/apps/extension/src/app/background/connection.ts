import type { Health } from "@speakkit/protocol";
import { createEngineClient, createHealthClient, launchApp, pairThenCheck } from "../../features/connection";
import { getPort, getToken, savePort } from "../../features/settings";
import { ignore, sleep } from "../../shared/ignore";
import { LINKS } from "../../shared/links";
import { checkSelfUpdate, clientHeaders } from "./self-update";

/** What the app clients need to reach the app: the fetch, the port it was last found on and the saved token. */
export const net = {
  fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), ...clientHeaders() } }),
  port: getPort,
  token: getToken,
};

export const health = createHealthClient({ ...net, now: Date.now, remember: savePort });

export const engine = createEngineClient(net);

// The UI wants HealthResult ({ ok, health, ms } | { ok: false, error }); /v1/health needs no token, so the token is checked separately.
type HealthResult = { ok: true; health: Health; ms: number } | { ok: false; error: "app-not-running" | "token-rejected" | "version-mismatch"; detail?: string };

let cached: { at: number; port: number; token: string; value: HealthResult } | undefined;

export const clearHealth = () => {
  cached = undefined;
  health.clear();
};

async function checkHealth(force: boolean): Promise<HealthResult> {
  const port = await getPort();
  const token = await getToken();
  if (!force && cached && cached.port === port && cached.token === token && Date.now() - cached.at < 3000) return cached.value;
  const t0 = Date.now();
  const r = await health.health(force);
  let value: HealthResult;
  if (!r.ok) value = { ok: false, error: r.code as "app-not-running" | "version-mismatch", detail: r.message };
  else {
    const auth = token ? await health.authCheck() : undefined;
    value = auth && !auth.ok ? { ok: false, error: auth.code as "token-rejected" | "app-not-running", detail: auth.message } : { ok: true, health: r.value, ms: Date.now() - t0 };
  }
  cached = { at: Date.now(), port, token, value };
  if (r.ok) void checkSelfUpdate(r.value.extensionVersion).catch(ignore); // a failed check retries at the next health answer
  return value;
}

let pairing: Promise<boolean> | undefined;

/** The health check, pairing first when the app answers and there is no token or it rejected the saved one, so nobody has to open the options page. */
export async function getHealthResult(force = false): Promise<HealthResult> {
  const r = await checkHealth(force);
  const rejected = !r.ok && r.error === "token-rejected";
  if (!rejected && !(r.ok && !(await getToken()))) return r; // a closed app is not asked to pair: that would use up the loopback wait
  pairing ??= pairThenCheck(rejected, async () => {}).finally(() => (pairing = undefined));
  return (await pairing) ? checkHealth(true) : r;
}

const BACKOFF_MS = [300, 900];

/** Before the app is needed: check and pair, waiting a little for an app that is just starting. Only on demand, never on a timer. */
export async function connect(delays = BACKOFF_MS, onWait?: (waiting: boolean) => void): Promise<HealthResult> {
  let r = await getHealthResult();
  const waiting = !r.ok && r.error === "app-not-running" && delays.length > 0;
  if (waiting) onWait?.(true);
  for (const ms of delays) {
    if (r.ok || r.error !== "app-not-running") break;
    await sleep(ms);
    r = await getHealthResult(true);
  }
  if (waiting) onWait?.(false);
  return r;
}

/** Opens the speakkit:// link in a background tab and waits for the app to answer. */
export async function startApp() {
  const r = await launchApp({
    openTab: async () => (await chrome.tabs.create({ url: LINKS.launch, active: false })).id,
    closeTab: (id) => chrome.tabs.remove(id),
    isRunning: async () => (await getHealthResult(true)).ok,
    sleep,
  });
  clearHealth();
  return r;
}
