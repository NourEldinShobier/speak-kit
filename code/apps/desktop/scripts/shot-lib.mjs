export const WINDOWS = ["index", "mini", "hud", "recorder"];

/** Parses argv (after the script name). Throws a clear message on a bad option. */
export function parseArgs(argv) {
  const o = { window: "all", clicks: [], wait: 1500, out: undefined };
  for (let i = 0; i < argv.length; i += 2) {
    const [key, val] = [argv[i], argv[i + 1]];
    if (val === undefined) throw new Error(`missing value for ${key}`);
    if (key === "--window") o.window = val;
    else if (key === "--click") o.clicks.push(val);
    else if (key === "--wait") o.wait = Number(val);
    else if (key === "--out") o.out = val;
    else throw new Error(`unknown option ${key}`);
  }
  if (o.window !== "all" && !WINDOWS.includes(o.window)) throw new Error(`--window must be all or one of ${WINDOWS.join(", ")}`);
  if (!Number.isFinite(o.wait) || o.wait < 0) throw new Error("--wait must be a number of milliseconds");
  return o;
}

/** Window name from a CDP target url such as http://localhost:5273/hud.html, or undefined for other pages (devtools, about:blank). */
export function windowName(url) {
  const m = /\/(index|mini|hud|recorder)\.html(?:[?#]|$)/.exec(String(url));
  return m?.[1];
}

/** The page targets to capture: [{ name, target }] for the requested window, in WINDOWS order. */
export function selectTargets(targets, which) {
  const pages = targets.filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  return WINDOWS.filter((n) => which === "all" || n === which).flatMap((name) => pages.filter((t) => windowName(t.url) === name).map((target) => ({ name, target })));
}

/** `2026-12-19T10-20-30` style folder name from a Date. */
export function stamp(d) {
  return d.toISOString().slice(0, 19).replaceAll(":", "-");
}

/** File base name for one window, for example `hud` or `index-2`. */
export function fileBase(name, n = 0) {
  return n > 0 ? `${name}-${n + 1}` : name;
}

/** Hides token-like runs (32+ url-safe characters) so output files never carry a secret. */
export function redact(text) {
  return String(text).replace(/[A-Za-z0-9_\-+/=]{32,}/g, "[REDACTED]");
}

/** Expression that returns every banner-like element with its text and computed margin and padding. */
export function bannerExpression() {
  const sel = '[role="alert"],[role="status"],[class*="notice" i],[class*="banner" i],[class*="alert" i],[class*="callout" i]';
  return `(() => [...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return { tag: el.tagName.toLowerCase(), role: el.getAttribute("role"), className: String(el.className).slice(0, 120), text: (el.innerText || "").trim().slice(0, 200),
      margin: s.margin, padding: s.padding, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
  }))()`;
}

/** Expression that clicks the smallest visible element whose text contains `text`; returns whether one was found. */
export function clickExpression(text) {
  return `(() => {
    const t = ${JSON.stringify(text)}.toLowerCase();
    const hits = [...document.querySelectorAll("body *")].filter((el) => el.offsetParent !== null && (el.innerText || "").toLowerCase().includes(t));
    const leaf = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)))[0];
    if (!leaf) return false;
    leaf.click();
    return true;
  })()`;
}
