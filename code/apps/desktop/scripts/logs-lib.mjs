// Pure parts of `pnpm logs` (scripts/logs.mjs): choosing run files, reading the NDJSON records of src/shared/log-record.ts and building the report.

const RANK = { error: 3, warn: 2, info: 1 };
const rank = (level) => RANK[level] ?? 0;
const REDACTED = "[redacted]";

/** Reads the command line. Throws an Error with the reason for anything unknown. */
export function parseArgs(argv, defaultDir) {
  const o = { dir: defaultDir, run: undefined, level: "warn", last: 20, follow: false };
  const args = [...argv];
  const value = (name) => {
    const v = args.shift();
    if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
    return v;
  };
  while (args.length) {
    const a = args.shift();
    if (a === "--follow") o.follow = true;
    else if (a === "--dir") o.dir = value(a);
    else if (a === "--run") o.run = value(a);
    else if (a === "--level") {
      o.level = value(a);
      if (o.level !== "warn" && o.level !== "error") throw new Error("--level must be warn or error");
    } else if (a === "--last") {
      o.last = Number(value(a));
      if (!Number.isInteger(o.last) || o.last < 1) throw new Error("--last must be a whole number of at least 1");
    } else throw new Error(`unknown option ${a}`);
  }
  return o;
}

/** The run file to read: the one whose name contains `run`, else the newest. `files` are `{ name, modified }`; null when there is none. */
export function pickRunFile(files, run) {
  const runs = files.filter((f) => /^run-.*\.ndjson$/.test(f.name)).sort((a, b) => b.modified - a.modified || (a.name < b.name ? 1 : -1));
  return (run ? runs.find((f) => f.name.includes(run)) : runs[0])?.name ?? null;
}

/** One line of a run file as a record; text that is not a record (a torn last line) comes back as an unknown-event record so nothing is lost. */
export function parseLine(text) {
  try {
    const r = JSON.parse(text);
    if (r && typeof r === "object" && typeof r.evt === "string") return r;
  } catch {
    // fall through
  }
  return { ts: "", level: "info", proc: "main", evt: "log.unparsed" };
}

const scalars = (o) =>
  Object.entries(o ?? {})
    .filter(([, v]) => v !== REDACTED && v !== undefined && typeof v !== "object")
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");

/** One readable line for a record. Fields whose value is "[redacted]" are left out. */
export function formatRecord(r) {
  const time = r.ts ? r.ts.slice(11, 23) : "--";
  let err = "";
  if (r.err) err = r.err.code ? ` ${r.err.code} ${scalars(r.err.args)}`.trimEnd() : ` ${r.err.name ?? "Error"}: ${String(r.err.message ?? "").split("\n")[0]}`;
  const ctx = scalars(r.ctx);
  return `${time} ${String(r.level).padEnd(5)} ${r.proc} ${r.evt}${err}${ctx ? ` ${ctx}` : ""}`;
}

/** Warnings and errors (at `level` or worse) with up to `before` lines of context, per-event counts, and the last run.start with the number of restarts. */
export function analyze(text, { level = "warn", last = 20, before = 3 } = {}) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const records = lines.map(parseLine);
  const min = rank(level);
  const counts = {};
  let lastStart = null;
  let starts = 0;
  const hits = [];
  records.forEach((r, i) => {
    counts[r.evt] = (counts[r.evt] ?? 0) + 1;
    if (r.evt === "run.start") {
      starts++;
      lastStart = r;
    }
    if (rank(r.level) >= min) hits.push(i);
  });
  const shown = hits.slice(-last);
  const printed = new Set();
  const entries = [];
  for (const i of shown) {
    const context = [];
    for (let j = Math.max(0, i - before); j < i; j++) if (!printed.has(j)) context.push(j);
    for (const j of context) printed.add(j);
    printed.add(i);
    entries.push({ index: i, context: context.map((j) => formatRecord(records[j])), line: formatRecord(records[i]) });
  }
  return { total: records.length, counts, lastStart, restarts: Math.max(0, starts - 1), problems: hits.length, entries };
}

/** The report as text. */
export function formatReport(a, { file, level }) {
  const out = [`${file}: ${a.total} lines, ${a.problems} at ${level} or worse${a.entries.length < a.problems ? ` (last ${a.entries.length} shown)` : ""}`];
  out.push(a.lastStart ? `last run.start: ${formatRecord(a.lastStart)}; ${a.restarts} restart${a.restarts === 1 ? "" : "s"} in this file` : "no run.start in this file");
  out.push("", `-- ${level} and worse --`);
  let previous = -2;
  for (const e of a.entries) {
    if (previous >= 0 && e.index - e.context.length - 1 > previous) out.push("  --");
    for (const c of e.context) out.push(`  ${c}`);
    out.push(`> ${e.line}`);
    previous = e.index;
  }
  if (a.entries.length === 0) out.push("(none)");
  out.push("", "-- events --");
  for (const [evt, n] of Object.entries(a.counts).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))) out.push(`${String(n).padStart(6)}  ${evt}`);
  return out.join("\n");
}

/** For --follow: the lines to print from newly appended text. Everything at `level` or worse, plus run.start boundaries. `rest` is a torn last line to prepend next time. */
export function followLines(chunk, rest, level) {
  const parts = (rest + chunk).split("\n");
  const keep = parts.pop() ?? "";
  const out = parts
    .filter(Boolean)
    .map(parseLine)
    .filter((r) => r.evt === "run.start" || rank(r.level) >= rank(level))
    .map(formatRecord);
  return { out, rest: keep };
}
