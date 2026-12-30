import dc from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";
import type { Pairing } from "../shared/ipc";

/** Requests the app makes to its own server carry this header, so they never count as a browser pairing. */
export const APP_CLIENT_HEADER = "x-speakkit-app";

/**
 * Is this request a call from a paired client? Valid bearer token on our port. Works on node's own `http.server.request.start`
 * channel, so the server package needs no hook. Returns the Origin (the extension id) or "" when absent.
 */
export function authedCall(req: Pick<IncomingMessage, "headers" | "socket">, token: string, port: number): { origin: string } | null {
  if (!token || !port || req.socket?.localPort !== port) return null;
  if (req.headers.authorization !== `Bearer ${token}` || req.headers[APP_CLIENT_HEADER]) return null;
  const o = req.headers.origin;
  return { origin: typeof o === "string" ? o : "" };
}

/** The extension version and browser a call reports in its headers; absent from calls of older extensions. */
export function clientOf(h: IncomingMessage["headers"] | undefined): { version: string; browser: string } | null {
  const v = h?.["x-speakkit-ext-version"];
  const b = h?.["x-speakkit-ext-browser"];
  return typeof v === "string" && /^[\d.]{1,20}$/.test(v) ? { version: v, browser: (typeof b === "string" ? b : "").slice(0, 40) } : null;
}

export function emptyPairing(): Pairing {
  return { firstSeenMs: null, lastSeenMs: null, origin: null };
}

/** Records authenticated calls in `p`; calls `onChange` when the first call arrives or the last-seen time moves by 5 s or more. */
export function watchPairing(p: Pairing, o: { token: () => string; port: () => number; onChange: () => void; now?: () => number }): () => void {
  const now = o.now ?? Date.now;
  const fn = (m: unknown) => {
    const req = (m as { request: IncomingMessage }).request;
    const hit: ({ origin: string } & { headers?: IncomingMessage["headers"] }) | null = authedCall(req, o.token(), o.port());
    if (hit) (hit as { headers?: IncomingMessage["headers"] }).headers = req.headers;
    if (!hit) return;
    const t = now();
    const first = p.firstSeenMs === null;
    const stale = p.lastSeenMs === null || t - p.lastSeenMs >= 5000;
    p.firstSeenMs ??= t;
    const c = clientOf(hit.headers);
    const known = c && p.clients?.[c.browser]?.version === c.version;
    if (c) (p.clients ??= {})[c.browser] = { version: c.version, lastSeenMs: t };
    if (first || stale || (c && !known)) {
      p.lastSeenMs = t;
      if (hit.origin) p.origin = hit.origin;
      o.onChange();
    }
  };
  dc.subscribe("http.server.request.start", fn);
  return () => dc.unsubscribe("http.server.request.start", fn);
}
