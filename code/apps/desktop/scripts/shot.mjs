// `pnpm shot`: reads the running dev app through the Chrome DevTools Protocol on 127.0.0.1:9333 (opened by `pnpm dev` only).
// Read-only except --click: screenshot, visible text, banner spacing and console errors per window.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bannerExpression, clickExpression, fileBase, parseArgs, redact, selectTargets, stamp } from "./shot-lib.mjs";

const DEBUG = "http://127.0.0.1:9333";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error(`cannot open ${url}`));
  });
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) waiting.get(msg.id)(msg);
    else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const n = ++id;
      const timer = setTimeout(() => rej(new Error(`${method} timed out`)), 8000);
      waiting.set(n, (msg) => {
        clearTimeout(timer);
        if (msg.error) rej(new Error(`${method}: ${msg.error.message}`));
        else res(msg.result);
      });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  return { send, events, close: () => ws.close() };
}

const evalValue = async (cdp, expression) => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;

function consoleEntries(events) {
  const out = [];
  for (const { method, params: p } of events) {
    if (method === "Runtime.exceptionThrown") out.push({ level: "exception", text: p.exceptionDetails.exception?.description ?? p.exceptionDetails.text });
    else if (method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(p.type)) out.push({ level: p.type, text: p.args.map((a) => a.value ?? a.description ?? "").join(" ") });
    else if (method === "Log.entryAdded" && ["error", "warning"].includes(p.entry.level)) out.push({ level: p.entry.level, text: p.entry.text });
  }
  return out.map((e) => ({ ...e, text: redact(e.text) }));
}

async function capture(target, opts, where) {
  const { dir, base } = where;
  const cdp = await connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    for (const text of opts.clicks) {
      if (!(await evalValue(cdp, clickExpression(text)))) console.warn(`[shot] no visible element with text "${text}" in ${base}`);
      await sleep(opts.wait);
    }
    await sleep(opts.clicks.length ? 0 : opts.wait);
    const png = (await cdp.send("Page.captureScreenshot", { format: "png" })).data;
    const text = redact(await evalValue(cdp, "document.body.innerText"));
    const banners = (await evalValue(cdp, bannerExpression())).map((b) => ({ ...b, text: redact(b.text) }));
    const files = [`${base}.png`, `${base}.txt`, `${base}.json`].map((f) => path.join(dir, f));
    writeFileSync(files[0], Buffer.from(png, "base64"));
    writeFileSync(files[1], text);
    writeFileSync(files[2], JSON.stringify({ url: target.url, banners, console: consoleEntries(cdp.events) }, null, 2));
    return files;
  } finally {
    cdp.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targets = await fetch(`${DEBUG}/json`).then(
    (r) => r.json(),
    () => undefined,
  );
  if (!targets) throw new Error(`nothing listens on ${DEBUG}: start pnpm dev first`);
  const dir = opts.out ?? path.join(repo, "tmp", "dev-data", "shots", stamp(new Date()));
  mkdirSync(dir, { recursive: true });
  const seen = {};
  for (const { name, target } of selectTargets(targets, opts.window)) {
    const base = fileBase(name, (seen[name] = (seen[name] ?? -1) + 1));
    try {
      (await capture(target, opts, { dir, base })).forEach((f) => console.log(f));
    } catch (e) {
      console.error(`[shot] ${base}: ${e.message}`);
      process.exitCode = 1;
    }
  }
  if (!Object.keys(seen).length) throw new Error(`no ${opts.window} window found; is the app running?`);
}

main().catch((e) => {
  console.error(`[shot] ${e.message}`);
  process.exit(1);
});
